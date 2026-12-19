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
  _runVad: (chunk: Float32Array) => Promise<boolean>
  _runInference: (chunk: Float32Array, isSpeechActive: boolean, emitEvents: boolean) => Promise<void>
}

const VAD_OPEN = 0.28

/**
 * Fallback hey_voxdev detector. A lower speech gate and a loud-score bypass
 * let the wake fire as soon as the phrase lands, without waiting on silence.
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
        const loud = score > 0.36
        const heard = score > self.config.detectionThreshold && (isSpeechActive || loud)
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
