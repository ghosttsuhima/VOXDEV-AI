/** Cloud STT via MediaRecorder, then ElevenLabs Scribe. */

import { speechTextFromReply, splitSpeechChunks } from '../../../shared/speechText'

export type VoicePhase = 'idle' | 'listening' | 'transcribing' | 'speaking'

export type VoiceListenHandle = {
  /** End recording and transcribe. */
  stop: () => void
  /** Abort recording/transcription without sending a transcript. */
  cancel: () => void
}

type PlaybackSession = {
  ctx: AudioContext | null
  source: AudioBufferSourceNode | null
  audio: HTMLAudioElement | null
  url: string | null
  resolve: () => void
}

let activePlayback: PlaybackSession | null = null
let speakGeneration = 0

function closeAudioContext(ctx: AudioContext | null): void {
  if (!ctx || ctx.state === 'closed') return
  try {
    void ctx.close().catch(() => undefined)
  } catch {
    /* already closed */
  }
}

/** Immediately halt ElevenLabs playback. */
export function stopSpeaking(): void {
  speakGeneration += 1
  const session = activePlayback
  activePlayback = null
  if (!session) return
  if (session.audio) {
    try {
      session.audio.onended = null
      session.audio.onerror = null
      session.audio.pause()
      session.audio.src = ''
    } catch {
      /* already stopped */
    }
  }
  if (session.url) {
    try {
      URL.revokeObjectURL(session.url)
    } catch {
      /* ignore */
    }
  }
  if (session.source) {
    try {
      session.source.onended = null
      session.source.stop(0)
    } catch {
      /* already stopped */
    }
    try {
      session.source.disconnect()
    } catch {
      /* ignore */
    }
  }
  closeAudioContext(session.ctx)
  session.resolve()
}

export function isSpeaking(): boolean {
  return activePlayback != null
}

/** Stop leftover command playback after a voice task so idle detect stays light. */
export function releaseCommandAudio(): void {
  stopSpeaking()
}

/** Hide noisy provider errors that the chat already explains elsewhere. */
export function limitNotice(message: string): string | null {
  const text = message.trim()
  return text ? text : null
}

function pickRecorderMimeType(): string {
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/mp4'
  ]
  for (const type of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported?.(type)) {
      return type
    }
  }
  return 'audio/webm'
}

function formatFromMime(mime: string): string {
  const lower = mime.toLowerCase()
  if (lower.includes('wav')) return 'wav'
  if (lower.includes('mpeg') || lower.includes('mp3')) return 'mp3'
  if (lower.includes('ogg')) return 'ogg'
  if (lower.includes('mp4') || lower.includes('m4a')) return 'm4a'
  return 'webm'
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Failed to read audio'))
    reader.onload = () => {
      const result = String(reader.result || '')
      const comma = result.indexOf(',')
      resolve(comma >= 0 ? result.slice(comma + 1) : result)
    }
    reader.readAsDataURL(blob)
  })
}

export async function ensureMicrophoneAccess(): Promise<{ ok: boolean; error?: string }> {
  if (!navigator.mediaDevices?.getUserMedia) {
    return { ok: false, error: 'Microphone API unavailable in this window' }
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    for (const track of stream.getTracks()) track.stop()
    return { ok: true }
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)
    if (/Permission|NotAllowed|denied/i.test(msg)) {
      return {
        ok: false,
        error: 'Microphone permission denied. Allow mic for VOXDEV AI in Windows privacy settings.'
      }
    }
    return { ok: false, error: msg }
  }
}

/**
 * Auto omits a forced language so English speech stays English.
 * Main-process STT rewrites any Urdu/Arabic result to Hindi.
 */
export function sttLanguageCode(language?: string): string | undefined {
  const raw = (language || '').trim()
  if (!raw || raw === 'Auto') return undefined
  if (raw === 'Hindi' || raw === 'hi-IN' || raw === 'hi') return 'hi'
  if (raw === 'English' || raw === 'en-IN' || raw === 'en') return 'en'
  return raw.slice(0, 2).toLowerCase()
}

export async function transcribeAudioBlob(
  blob: Blob,
  language?: string
): Promise<{ ok: true; text: string; providerLabel: string } | { ok: false; error: string }> {
  if (!window.electronAPI?.aiStt) {
    return { ok: false, error: 'STT IPC unavailable — rebuild/restart Electron.' }
  }
  if (!blob.size) return { ok: false, error: 'Empty recording' }
  const audioBase64 = await blobToBase64(blob)
  const format = formatFromMime(blob.type || 'audio/webm')
  const languageCode = sttLanguageCode(language)
  const result = await window.electronAPI.aiStt({
    audioBase64,
    format,
    ...(languageCode ? { language: languageCode } : {})
  })
  if (!result.ok) return { ok: false, error: result.error }
  return { ok: true, text: result.text, providerLabel: result.providerLabel }
}

/**
 * Record from the mic, then transcribe with ElevenLabs Scribe.
 * Click stop (or auto maxMs) to end listening and start transcription.
 * Does not use webkitSpeechRecognition (fails with "network" in Electron).
 */
export function startVoiceDictation(options: {
  lang?: string
  maxMs?: number
  /** Stop & transcribe after this much trailing silence once speech begins (default 2500). */
  silenceMs?: number
  /** Abort with onNoSpeech if nothing is heard within this window (default 2500). */
  noSpeechMs?: number
  /** Ignore speech energy at the start so a wake-word tail is not treated as the command. */
  ignoreSpeechMs?: number
  /** Fired when recording aborted because no speech was heard. */
  onNoSpeech?: () => void
  onPhase?: (phase: Exclude<VoicePhase, 'idle' | 'speaking'>) => void
  onPartial?: (text: string) => void
  onFinal: (text: string) => void
  onError?: (message: string) => void
  onEnd?: () => void
}): VoiceListenHandle | { error: string } {
  if (typeof MediaRecorder === 'undefined') {
    return { error: 'MediaRecorder unavailable — cannot capture mic audio.' }
  }
  if (!window.electronAPI?.aiStt) {
    return { error: 'Cloud STT unavailable — rebuild/restart Electron.' }
  }

  let stopped = false
  let cancelled = false
  let noSpeech = false
  let speechStarted = false
  let peakRms = 0
  let userStopped = false
  let mediaRecorder: MediaRecorder | null = null
  let stream: MediaStream | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  let vadTimer: ReturnType<typeof setInterval> | null = null
  let vadCtx: AudioContext | null = null
  const chunks: BlobPart[] = []
  const sttLang = options.lang

  const markNoSpeechAndStop = (): void => {
    noSpeech = true
    cancelled = true
    if (mediaRecorder && mediaRecorder.state === 'recording') {
      try {
        mediaRecorder.requestData()
      } catch {
        /* ignore */
      }
      try {
        mediaRecorder.stop()
      } catch {
        /* ignore */
      }
    }
  }

  const cleanupStream = (): void => {
    try {
      if (timer) {
        clearTimeout(timer)
        timer = null
      }
      if (vadTimer) {
        clearInterval(vadTimer)
        vadTimer = null
      }
      closeAudioContext(vadCtx)
      vadCtx = null
      if (stream) {
        for (const track of stream.getTracks()) track.stop()
        stream = null
      }
    } catch {
      stream = null
      vadCtx = null
    }
  }

  const finish = async (recorder: MediaRecorder): Promise<void> => {
    if (stopped) return
    stopped = true
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
    if (cancelled) {
      cleanupStream()
      if (noSpeech) options.onNoSpeech?.()
      options.onEnd?.()
      return
    }
    try {
      options.onPhase?.('transcribing')

      const mime = recorder.mimeType || 'audio/webm'
      const blob = new Blob(chunks, { type: mime })
      cleanupStream()

      const heardSpeech = speechStarted || peakRms >= 0.006 || (userStopped && blob.size >= 2500 && peakRms >= 0.004)
      if (!heardSpeech || blob.size < 800 || peakRms < 0.004) {
        options.onNoSpeech?.()
        options.onEnd?.()
        return
      }

      const result = await Promise.race([
        transcribeAudioBlob(blob, sttLang),
        new Promise<{ ok: false; error: string }>((resolve) => {
          window.setTimeout(() => resolve({ ok: false, error: 'STT timeout' }), 20000)
        })
      ])
      if (cancelled) {
        options.onEnd?.()
        return
      }
      if (!result.ok) {
        if (/empty transcript|heard nothing|no speech|too short|timeout/i.test(result.error)) {
          options.onNoSpeech?.()
        } else {
          options.onError?.(result.error)
        }
        options.onEnd?.()
        return
      }
      if (!result.text.trim()) {
        options.onNoSpeech?.()
        options.onEnd?.()
        return
      }
      options.onPartial?.(result.text)
      options.onFinal(result.text.trim())
      options.onEnd?.()
    } catch (error) {
      cleanupStream()
      if (cancelled) {
        options.onEnd?.()
        return
      }
      options.onError?.(error instanceof Error ? error.message : String(error))
      options.onEnd?.()
    }
  }

  const startRecording = async (): Promise<void> => {
    try {
      const micConstraints: MediaStreamConstraints = {
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1
        }
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia(micConstraints)
      } catch (firstError) {
        await new Promise((resolve) => window.setTimeout(resolve, 80))
        try {
          stream = await navigator.mediaDevices.getUserMedia(micConstraints)
        } catch {
          throw firstError
        }
      }
      if (cancelled) {
        cleanupStream()
        options.onEnd?.()
        return
      }
      const mimeType = pickRecorderMimeType()
      mediaRecorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
      mediaRecorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) chunks.push(event.data)
      }
      mediaRecorder.onerror = () => {
        if (!stopped) {
          stopped = true
          cleanupStream()
          if (!cancelled) options.onError?.('Microphone recording failed.')
          options.onEnd?.()
        }
      }
      mediaRecorder.onstop = () => {
        if (mediaRecorder) void finish(mediaRecorder)
      }

      options.onPhase?.('listening')
      options.onPartial?.('')
      mediaRecorder.start(100)

      // Silence VAD: ignore the first moments (click / speaker tail), require a
      // short run of speech, then stop after trailing silence. Incomplete live
      // WebM is not sent to Whisper — those partial clips garble the transcript.
      const silenceMs = options.silenceMs ?? 620
      const noSpeechMs = options.noSpeechMs ?? 7000
      const ignoreSpeechMs = Math.max(0, options.ignoreSpeechMs ?? 40)
      const listenStartedAt = Date.now()
      speechStarted = false
      peakRms = 0
      let noiseFloor = 0.003
      let loudFrames = 0
      let lastVoiceAt = Date.now()
      vadCtx = new AudioContext()
      await vadCtx.resume().catch(() => undefined)
      const analyser = vadCtx.createAnalyser()
      analyser.fftSize = 2048
      vadCtx.createMediaStreamSource(stream).connect(analyser)
      const vadBuf = new Float32Array(analyser.fftSize)
      vadTimer = setInterval(() => {
        if (!mediaRecorder || mediaRecorder.state !== 'recording') return
        if (vadCtx?.state === 'suspended') void vadCtx.resume().catch(() => undefined)
        analyser.getFloatTimeDomainData(vadBuf)
        let sum = 0
        for (let i = 0; i < vadBuf.length; i++) sum += vadBuf[i] * vadBuf[i]
        const rms = Math.sqrt(sum / vadBuf.length)
        const now = Date.now()
        peakRms = Math.max(peakRms, rms)
        if (now - listenStartedAt < ignoreSpeechMs) {
          if (rms < 0.03) noiseFloor = Math.min(0.02, Math.max(noiseFloor, rms))
          return
        }
        const speechGate = Math.max(0.0045, Math.min(0.018, noiseFloor * 2.2 + 0.0015))
        if (rms > speechGate) {
          loudFrames += 1
          if (loudFrames >= 1) {
            speechStarted = true
            lastVoiceAt = now
          }
        } else {
          loudFrames = 0
        }
        const silentFor = now - lastVoiceAt
        if (speechStarted ? silentFor >= silenceMs : now - listenStartedAt >= noSpeechMs) {
          if (!speechStarted) {
            if (peakRms >= 0.006) {
              speechStarted = true
            } else {
              markNoSpeechAndStop()
              return
            }
          }
          try {
            mediaRecorder.requestData()
          } catch {
            /* ignore */
          }
          try {
            mediaRecorder.stop()
          } catch {
            /* ignore */
          }
        }
      }, 40)

      const maxMs = options.maxMs ?? 16000
      timer = setTimeout(() => {
        if (mediaRecorder && mediaRecorder.state === 'recording') {
          if (!speechStarted) {
            if (peakRms >= 0.006) {
              speechStarted = true
            } else {
              markNoSpeechAndStop()
              return
            }
          }
          try {
            mediaRecorder.requestData()
          } catch {
            /* ignore */
          }
          try {
            mediaRecorder.stop()
          } catch {
            /* ignore */
          }
        }
      }, maxMs)
    } catch (error) {
      stopped = true
      cleanupStream()
      if (!cancelled) {
        const msg = error instanceof Error ? error.message : String(error)
        options.onError?.(
          /Permission|NotAllowed|denied/i.test(msg)
            ? 'Microphone permission denied.'
            : msg
        )
      }
      options.onEnd?.()
    }
  }

  void startRecording()

  return {
    stop: () => {
      if (stopped || cancelled) return
      userStopped = true
      if (mediaRecorder && mediaRecorder.state === 'recording') {
        if (!speechStarted && peakRms < 0.006) {
          markNoSpeechAndStop()
          return
        }
        try {
          mediaRecorder.requestData()
        } catch {
          /* ignore */
        }
        try {
          mediaRecorder.stop()
        } catch {
          stopped = true
          cleanupStream()
          options.onEnd?.()
        }
        return
      }
      stopped = true
      cleanupStream()
      options.onEnd?.()
    },
    cancel: () => {
      if (cancelled) return
      cancelled = true
      if (mediaRecorder && mediaRecorder.state === 'recording') {
        try {
          mediaRecorder.stop()
        } catch {
          stopped = true
          cleanupStream()
          options.onEnd?.()
        }
        return
      }
      // Already past recording (e.g. transcribing) — ignore STT result via cancelled flag.
      if (!stopped) {
        stopped = true
        cleanupStream()
        options.onEnd?.()
      }
    }
  }
}

/** Decode base64 s16le mono PCM and play via Web Audio (stoppable via stopSpeaking). */
export async function playPcmBase64(
  audioBase64: string,
  sampleRate = 44100
): Promise<{ stopped: boolean }> {
  const myGen = speakGeneration

  const binary = atob(audioBase64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)

  const usable = bytes.byteLength - (bytes.byteLength % 2)
  const samples = new Int16Array(bytes.buffer, bytes.byteOffset, usable / 2)
  const audioCtx = new AudioContext({ sampleRate })
  await audioCtx.resume().catch(() => undefined)
  const buffer = audioCtx.createBuffer(1, samples.length, sampleRate)
  const channel = buffer.getChannelData(0)
  for (let i = 0; i < samples.length; i++) {
    channel[i] = samples[i] / 32768
  }
  const source = audioCtx.createBufferSource()
  source.buffer = buffer
  source.connect(audioCtx.destination)

  const stopped = await new Promise<boolean>((resolve, reject) => {
    const finish = (wasStopped: boolean): void => {
      if (activePlayback?.source === source) activePlayback = null
      closeAudioContext(audioCtx)
      resolve(wasStopped)
    }
    activePlayback = {
      ctx: audioCtx,
      source,
      audio: null,
      url: null,
      resolve: () => finish(true)
    }
    source.onended = () => {
      // Natural end vs stopSpeaking (which nulls onended before stop).
      finish(speakGeneration !== myGen)
    }
    try {
      source.start(0)
    } catch (error) {
      activePlayback = null
      closeAudioContext(audioCtx)
      reject(error instanceof Error ? error : new Error(String(error)))
    }
  })

  return { stopped: stopped || speakGeneration !== myGen }
}

/** Play ElevenLabs MP3, or raw PCM if an older reply is still cached. */
export async function playTtsBase64(
  audioBase64: string,
  mimeType?: string,
  sampleRate = 44100
): Promise<{ stopped: boolean }> {
  const mime = (mimeType || '').toLowerCase()
  if (mime.includes('pcm') || mime.includes('l16') || mime.includes('raw')) {
    return playPcmBase64(audioBase64, sampleRate)
  }

  const myGen = speakGeneration
  const binary = atob(audioBase64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)

  const playWithElement = (): Promise<{ stopped: boolean }> => {
    const blob = new Blob([bytes], { type: mimeType || 'audio/mpeg' })
    const url = URL.createObjectURL(blob)
    const audio = new Audio(url)
    audio.preload = 'auto'
    return new Promise((resolve, reject) => {
      const finish = (wasStopped: boolean): void => {
        if (activePlayback?.audio === audio) activePlayback = null
        try {
          URL.revokeObjectURL(url)
        } catch {
          /* ignore */
        }
        resolve({ stopped: wasStopped || speakGeneration !== myGen })
      }
      activePlayback = {
        ctx: null,
        source: null,
        audio,
        url,
        resolve: () => finish(true)
      }
      audio.onended = () => {
        const duration = Number.isFinite(audio.duration) ? audio.duration : 0
        if (!wasStoppedEarly(audio, duration)) {
          finish(false)
          return
        }
        window.setTimeout(() => {
          if (speakGeneration !== myGen) {
            finish(true)
            return
          }
          if (audio.ended && audio.currentTime + 0.25 >= (audio.duration || 0)) {
            finish(false)
            return
          }
          void audio.play().catch(() => finish(false))
        }, 80)
      }
      audio.onerror = () => {
        if (activePlayback?.audio === audio) activePlayback = null
        try {
          URL.revokeObjectURL(url)
        } catch {
          /* ignore */
        }
        reject(new Error('ElevenLabs audio playback failed'))
      }
      void audio.play().catch((error: unknown) => {
        if (activePlayback?.audio === audio) activePlayback = null
        try {
          URL.revokeObjectURL(url)
        } catch {
          /* ignore */
        }
        reject(error instanceof Error ? error : new Error(String(error)))
      })
    })
  }

  try {
    const audioCtx = new AudioContext()
    await audioCtx.resume().catch(() => undefined)
    const buffer = await audioCtx.decodeAudioData(bytes.buffer.slice(0))
    const source = audioCtx.createBufferSource()
    source.buffer = buffer
    source.connect(audioCtx.destination)

    const stopped = await new Promise<boolean>((resolve, reject) => {
      const finish = (wasStopped: boolean): void => {
        if (activePlayback?.source === source) activePlayback = null
        closeAudioContext(audioCtx)
        resolve(wasStopped)
      }
      activePlayback = {
        ctx: audioCtx,
        source,
        audio: null,
        url: null,
        resolve: () => finish(true)
      }
      source.onended = () => {
        finish(speakGeneration !== myGen)
      }
      try {
        source.start(0)
      } catch (error) {
        activePlayback = null
        closeAudioContext(audioCtx)
        reject(error instanceof Error ? error : new Error(String(error)))
      }
    })

    return { stopped: stopped || speakGeneration !== myGen }
  } catch {
    if (speakGeneration !== myGen) return { stopped: true }
  }

  return playWithElement()
}

function wasStoppedEarly(audio: HTMLAudioElement, duration: number): boolean {
  if (!duration || duration === Infinity) return audio.currentTime < 0.4
  return audio.currentTime + 0.35 < duration
}

/** Short listen cue so the user knows the command mic is open. */
export async function playListenCue(): Promise<void> {
  const audioCtx = new AudioContext()
  await audioCtx.resume().catch(() => undefined)
  const oscillator = audioCtx.createOscillator()
  const gain = audioCtx.createGain()
  oscillator.type = 'sine'
  oscillator.frequency.value = 880
  gain.gain.value = 0.0001
  oscillator.connect(gain)
  gain.connect(audioCtx.destination)
  const now = audioCtx.currentTime
  gain.gain.exponentialRampToValueAtTime(0.08, now + 0.02)
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12)
  oscillator.start(now)
  oscillator.stop(now + 0.13)
  await new Promise<void>((resolve) => {
    let done = false
    const finish = (): void => {
      if (done) return
      done = true
      resolve()
    }
    oscillator.onended = finish
    window.setTimeout(finish, 200)
  })
  closeAudioContext(audioCtx)
}

export async function speakAssistantReply(
  text: string,
  voiceId?: string
): Promise<{ ok: boolean; error?: string; providerLabel?: string; stopped?: boolean }> {
  const trimmed = speechTextFromReply(text)
  const chunks = splitSpeechChunks(trimmed)
  if (!chunks.length) return { ok: true, stopped: false }
  if (!window.electronAPI?.aiTts) {
    return { ok: false, error: 'TTS IPC unavailable' }
  }
  stopSpeaking()
  const myGen = speakGeneration
  let providerLabel: string | undefined
  for (const chunk of chunks) {
    if (speakGeneration !== myGen) return { ok: true, stopped: true, providerLabel }
    const result = await window.electronAPI.aiTts({
      text: chunk,
      ...(voiceId ? { voice: voiceId } : {})
    })
    if (speakGeneration !== myGen) return { ok: true, stopped: true, providerLabel }
    if (!result.ok) return { ok: false, error: result.error, providerLabel }
    providerLabel = result.providerLabel
    try {
      const played = await playTtsBase64(
        result.audioBase64,
        result.mimeType,
        result.sampleRate || 44100
      )
      if (played.stopped || speakGeneration !== myGen) {
        return { ok: true, providerLabel, stopped: true }
      }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error), providerLabel }
    }
  }
  return { ok: true, providerLabel, stopped: false }
}
