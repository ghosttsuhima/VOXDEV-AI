import { WakeWordEngine } from 'openwakeword-wasm-browser'
import * as ort from 'onnxruntime-web'

type KeywordModel = {
  history: Float32Array[]
  windowSize: number
  session: {
    inputNames: string[]
    outputNames: string[]
    run: (feeds: Record<string, unknown>) => Promise<Record<string, { data: Float32Array }>>
  }
  scores: number[]
}

type EngineFields = {
  config: {
    frameSize: number
    sampleRate: number
    detectionThreshold: number
    cooldownMs: number
    debug?: boolean
  }
  _vadModel: {
    run: (feeds: Record<string, unknown>) => Promise<{
      hn: unknown
      cn: unknown
      output: { data: Float32Array }
    }>
  }
  _vadState: { h: unknown; c: unknown }
  _emitter: { emit: (event: string, payload?: unknown) => void }
  _melspecModel: {
    inputNames: string[]
    outputNames: string[]
    run: (feeds: Record<string, unknown>) => Promise<Record<string, { data: Float32Array }>>
  }
  _melBuffer: Float32Array[]
  _embeddingModel: {
    inputNames: string[]
    outputNames: string[]
    run: (feeds: Record<string, unknown>) => Promise<Record<string, { data: Float32Array }>>
  }
  _keywordModels: Record<string, KeywordModel>
  _activeKeywords: Set<string>
  _isDetectionCoolingDown: boolean
  _debug: (...args: unknown[]) => void
  _runVad: (chunk: Float32Array) => Promise<boolean>
  _runInference: (chunk: Float32Array, isSpeechActive: boolean, emitEvents: boolean) => Promise<void>
}

const VAD_OPEN = 0.5

const WAKE_THRESHOLD = 0.86
const WAKE_HOLD_FRAMES = 3
const WAKE_CONFIRM_THRESHOLD = 0.48
const WAKE_CONFIRM_HOLD = 1
const WAKE_GAIN_PEAK = 14000

/**
 * One voxdev model. Detection needs real speech and three high scores in a row.
 * A Windows candidate clip must also clear this model before the command mic opens.
 * Live false clips stay near 0.00-0.34. Spoken "voxdev" on this PC scored 0.49-0.78.
 */
export function createVoxWakeEngine(
  options: ConstructorParameters<typeof WakeWordEngine>[0]
): WakeWordEngine {
  const engine = new WakeWordEngine(options)
  const self = engine as unknown as EngineFields

  self._runVad = async (chunk: Float32Array): Promise<boolean> => {
    try {
      const tensor = new ort.Tensor('float32', chunk, [1, chunk.length])
      const sr = new ort.Tensor('int64', [BigInt(self.config.sampleRate)], [])
      const res = await self._vadModel.run({ input: tensor, sr, h: self._vadState.h, c: self._vadState.c })
      self._vadState.h = res.hn
      self._vadState.c = res.cn
      return res.output.data[0] > VAD_OPEN
    } catch (error) {
      self._emitter.emit('error', error)
      return false
    }
  }

  self._runInference = async (
    chunk: Float32Array,
    isSpeechActive: boolean,
    emitEvents: boolean
  ): Promise<void> => {
    const melspecTensor = new ort.Tensor('float32', chunk, [1, self.config.frameSize])
    const melspecResults = await self._melspecModel.run({
      [self._melspecModel.inputNames[0]]: melspecTensor
    })
    const newMelData = melspecResults[self._melspecModel.outputNames[0]].data
    for (let j = 0; j < newMelData.length; j++) newMelData[j] = newMelData[j] / 10.0 + 2.0
    for (let j = 0; j < 5; j++) {
      self._melBuffer.push(new Float32Array(newMelData.subarray(j * 32, (j + 1) * 32)))
    }

    while (self._melBuffer.length >= 76) {
      const windowFrames = self._melBuffer.slice(0, 76)
      const flattenedMel = new Float32Array(76 * 32)
      for (let j = 0; j < windowFrames.length; j++) flattenedMel.set(windowFrames[j], j * 32)
      const embeddingOut = await self._embeddingModel.run({
        [self._embeddingModel.inputNames[0]]: new ort.Tensor('float32', flattenedMel, [1, 76, 32, 1])
      })
      const embeddingVector = new Float32Array(embeddingOut[self._embeddingModel.outputNames[0]].data)

      for (const name of Object.keys(self._keywordModels)) {
        const keywordModel = self._keywordModels[name]
        keywordModel.history.shift()
        keywordModel.history.push(embeddingVector)
        const flattenedEmbeddings = new Float32Array(keywordModel.windowSize * 96)
        for (let j = 0; j < keywordModel.history.length; j++) {
          flattenedEmbeddings.set(keywordModel.history[j], j * 96)
        }
        const results = await keywordModel.session.run({
          [keywordModel.session.inputNames[0]]: new ort.Tensor('float32', flattenedEmbeddings, [
            1,
            keywordModel.windowSize,
            96
          ])
        })
        const score = results[keywordModel.session.outputNames[0]].data[0]
        keywordModel.scores.shift()
        keywordModel.scores.push(score)
        const keywordActive = self._activeKeywords.has(name)
        const threshold = Math.max(self.config.detectionThreshold, WAKE_THRESHOLD)
        const recent = keywordModel.scores.slice(-WAKE_HOLD_FRAMES)
        const heard =
          recent.length === WAKE_HOLD_FRAMES &&
          recent.every((value) => value > threshold) &&
          isSpeechActive
        if (emitEvents && keywordActive && heard && !self._isDetectionCoolingDown) {
          self._isDetectionCoolingDown = true
          self._emitter.emit('detect', { keyword: name, score, at: performance.now() })
          setTimeout(() => {
            self._isDetectionCoolingDown = false
          }, self.config.cooldownMs)
        }
      }
      self._melBuffer.splice(0, 8)
    }
  }

  return engine
}

type ConfirmEngine = WakeWordEngine & {
  config: { frameSize: number; sampleRate: number }
  _embeddingWindowSize: number
  _keywordModels?: Record<string, { scores: number[] }>
  _resetState: () => void
  _processChunk: (chunk: Float32Array, opts?: { emitEvents?: boolean }) => Promise<void>
}

let sharedDecodeCtx: AudioContext | null = null

/** Drop the wake decode context after a command so idle detect stays light. */
export function releaseWakeAudio(): void {
  const ctx = sharedDecodeCtx
  sharedDecodeCtx = null
  if (!ctx || ctx.state === 'closed') return
  void ctx.close().catch(() => undefined)
}

async function decodeWakeWav(buffer: ArrayBuffer): Promise<AudioBuffer> {
  if (!sharedDecodeCtx || sharedDecodeCtx.state === 'closed') {
    sharedDecodeCtx = new AudioContext()
  }
  if (sharedDecodeCtx.state === 'suspended') {
    await sharedDecodeCtx.resume().catch(() => undefined)
  }
  return sharedDecodeCtx.decodeAudioData(buffer.slice(0))
}

/** Same scoring path as engine.runWav, but one shared AudioContext so confirm cannot stall. */
async function scoreWakeWav(engine: WakeWordEngine, buffer: ArrayBuffer): Promise<number> {
  const self = engine as ConfirmEngine
  self._resetState()
  const decoded = await decodeWakeWav(buffer)
  const frames = Math.max(1, Math.ceil((decoded.length * self.config.sampleRate) / decoded.sampleRate))
  const offline = new OfflineAudioContext(1, frames, self.config.sampleRate)
  const src = offline.createBufferSource()
  src.buffer = decoded
  src.connect(offline.destination)
  src.start()
  const rendered = await offline.startRendering()
  const audioData = rendered.getChannelData(0)
  const minRequiredSamples = self._embeddingWindowSize * self.config.frameSize
  let padded = audioData
  if (padded.length < minRequiredSamples) {
    const next = new Float32Array(minRequiredSamples)
    next.set(padded, 0)
    padded = next
  }
  let highest = 0
  const steps = Math.floor(padded.length / self.config.frameSize)
  for (let i = 0; i < steps; i++) {
    const chunk = padded.subarray(i * self.config.frameSize, (i + 1) * self.config.frameSize)
    await self._processChunk(chunk, { emitEvents: false })
    const scores = self._keywordModels?.voxdev?.scores
    const tail = scores?.[scores.length - 1] ?? 0
    if (tail > highest) highest = tail
  }
  return highest
}

function wavBuffer(wav: ArrayBuffer | Uint8Array | string): ArrayBuffer {
  if (typeof wav === 'string') {
    const binary = atob(wav)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    return bytes.buffer
  }
  const bytes = wav instanceof ArrayBuffer ? new Uint8Array(wav) : wav
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return copy.buffer
}

function findWavDataOffset(view: DataView): number {
  if (view.byteLength < 44) return -1
  let offset = 12
  while (offset + 8 <= view.byteLength) {
    const id = String.fromCharCode(
      view.getUint8(offset),
      view.getUint8(offset + 1),
      view.getUint8(offset + 2),
      view.getUint8(offset + 3)
    )
    const size = view.getUint32(offset + 4, true)
    if (id === 'data') return offset + 8
    offset += 8 + size + (size % 2)
  }
  return 44
}

/** Quiet Windows clips score low. Raise speech peak before the proven runWav path. */
function normalizeWakeWav(buffer: ArrayBuffer): ArrayBuffer {
  const bytes = new Uint8Array(buffer.slice(0))
  if (bytes.byteLength < 46) return bytes.buffer
  const view = new DataView(bytes.buffer)
  const dataOffset = findWavDataOffset(view)
  if (dataOffset < 0 || dataOffset + 2 > bytes.byteLength) return bytes.buffer
  let peak = 0
  for (let i = dataOffset; i + 1 < bytes.byteLength; i += 2) {
    const sample = view.getInt16(i, true)
    const abs = sample < 0 ? -sample : sample
    if (abs > peak) peak = abs
  }
  if (peak < 700 || peak >= WAKE_GAIN_PEAK) return bytes.buffer
  const gain = WAKE_GAIN_PEAK / peak
  for (let i = dataOffset; i + 1 < bytes.byteLength; i += 2) {
    const boosted = Math.max(-32767, Math.min(32767, Math.round(view.getInt16(i, true) * gain)))
    view.setInt16(i, boosted, true)
  }
  return bytes.buffer
}

export function silentWakeWav(durationMs = 1300, sampleRate = 16000): ArrayBuffer {
  const samples = Math.max(1, Math.round((durationMs / 1000) * sampleRate))
  const bytes = new Uint8Array(44 + samples * 2)
  const view = new DataView(bytes.buffer)
  const writeString = (offset: number, text: string): void => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i))
  }
  writeString(0, 'RIFF')
  view.setUint32(4, 36 + samples * 2, true)
  writeString(8, 'WAVE')
  writeString(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  writeString(36, 'data')
  view.setUint32(40, samples * 2, true)
  return bytes.buffer
}

/** Score a Windows wake clip. Accept only when the voxdev model stays high. */
export async function confirmVoxdevClip(
  engine: WakeWordEngine,
  wav: ArrayBuffer | Uint8Array | string
): Promise<{ ok: boolean; score: number; ms: number }> {
  const started = performance.now()
  const score = await scoreWakeWav(engine, normalizeWakeWav(wavBuffer(wav)))
  const scores = (engine as ConfirmEngine)._keywordModels?.voxdev?.scores ?? []
  let hold = 0
  let maxHold = 0
  for (const value of scores) {
    if (value >= WAKE_CONFIRM_THRESHOLD) {
      hold += 1
      if (hold > maxHold) maxHold = hold
    } else {
      hold = 0
    }
  }
  return {
    ok: score >= WAKE_CONFIRM_THRESHOLD && maxHold >= WAKE_CONFIRM_HOLD,
    score,
    ms: Math.round(performance.now() - started)
  }
}
