/** Cloud STT via MediaRecorder + Deepgram nova-3, then Groq Whisper (not Chromium Web Speech). */

export type VoicePhase = 'idle' | 'listening' | 'transcribing' | 'speaking'

export type VoiceListenHandle = {
  /** End recording and transcribe. */
  stop: () => void
  /** Abort recording/transcription without sending a transcript. */
  cancel: () => void
}

type PlaybackSession = {
  ctx: AudioContext
  source: AudioBufferSourceNode
  resolve: () => void
}

let activePlayback: PlaybackSession | null = null
let speakGeneration = 0

/** Immediately halt ElevenLabs playback. */
export function stopSpeaking(): void {
  speakGeneration += 1
  const session = activePlayback
  activePlayback = null
  if (!session) return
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
  void session.ctx.close().catch(() => undefined)
  session.resolve()
}

export function isSpeaking(): boolean {
  return activePlayback != null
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
 * Record from the mic, then transcribe with Deepgram nova-3, then Groq Whisper.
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
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
    if (vadTimer) {
      clearInterval(vadTimer)
      vadTimer = null
    }
    if (vadCtx) {
      void vadCtx.close().catch(() => undefined)
      vadCtx = null
    }
    if (stream) {
      for (const track of stream.getTracks()) track.stop()
      stream = null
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
    options.onPhase?.('transcribing')

    const mime = recorder.mimeType || 'audio/webm'
    const blob = new Blob(chunks, { type: mime })
    cleanupStream()

    const heardSpeech = speechStarted || (userStopped && blob.size >= 2500 && peakRms >= 0.006)
    if (!heardSpeech || blob.size < 1200) {
      options.onNoSpeech?.()
      options.onEnd?.()
      return
    }

    try {
      const result = await transcribeAudioBlob(blob, sttLang)
      if (cancelled) {
        options.onEnd?.()
        return
      }
      if (!result.ok) {
        options.onError?.(result.error)
        options.onEnd?.()
        return
      }
      if (!result.text.trim()) {
        options.onError?.('Heard nothing — try again and speak clearly.')
        options.onEnd?.()
        return
      }
      options.onPartial?.(result.text)
      options.onFinal(result.text.trim())
      options.onEnd?.()
    } catch (error) {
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
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1
        }
      })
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
      mediaRecorder.start(250)

      // Silence VAD: ignore the first moments (click / speaker tail), require a
      // short run of speech, then stop after trailing silence. Incomplete live
      // WebM is not sent to Whisper — those partial clips garble the transcript.
      const silenceMs = options.silenceMs ?? 1600
      const noSpeechMs = options.noSpeechMs ?? 7000
      const ignoreSpeechMs = Math.max(280, options.ignoreSpeechMs ?? 280)
      const listenStartedAt = Date.now()
      speechStarted = false
      peakRms = 0
      let noiseFloor = 0.003
      let vadAlive = false
      let loudFrames = 0
      let lastVoiceAt = Date.now()
      vadCtx = new AudioContext()
      void vadCtx.resume().catch(() => undefined)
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
        if (rms > 0.0008) vadAlive = true
        if (!vadAlive && now - listenStartedAt >= 700 && peakRms >= 0.006) {
          speechStarted = true
          lastVoiceAt = now
        }
        if (now - listenStartedAt < ignoreSpeechMs) {
          noiseFloor = Math.max(noiseFloor, rms)
          return
        }
        const speechGate = Math.max(0.007, noiseFloor * 1.8)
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
            /* ignore */
          }
        }
      }, 100)

      const maxMs = options.maxMs ?? 16000
      timer = setTimeout(() => {
        if (mediaRecorder && mediaRecorder.state === 'recording') {
          if (!speechStarted) {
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
  stopSpeaking()
  const myGen = speakGeneration

  const binary = atob(audioBase64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)

  const usable = bytes.byteLength - (bytes.byteLength % 2)
  const samples = new Int16Array(bytes.buffer, bytes.byteOffset, usable / 2)
  const audioCtx = new AudioContext({ sampleRate })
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
      void audioCtx.close().finally(() => resolve(wasStopped))
    }
    activePlayback = {
      ctx: audioCtx,
      source,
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
      void audioCtx.close()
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
  if (!mime.includes('mpeg') && !mime.includes('mp3')) {
    return playPcmBase64(audioBase64, sampleRate)
  }

  stopSpeaking()
  const myGen = speakGeneration
  const binary = atob(audioBase64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)

  const audioCtx = new AudioContext()
  const buffer = await audioCtx.decodeAudioData(bytes.buffer.slice(0))
  const source = audioCtx.createBufferSource()
  source.buffer = buffer
  source.connect(audioCtx.destination)

  const stopped = await new Promise<boolean>((resolve, reject) => {
    const finish = (wasStopped: boolean): void => {
      if (activePlayback?.source === source) activePlayback = null
      void audioCtx.close().finally(() => resolve(wasStopped))
    }
    activePlayback = {
      ctx: audioCtx,
      source,
      resolve: () => finish(true)
    }
    source.onended = () => {
      finish(speakGeneration !== myGen)
    }
    try {
      source.start(0)
    } catch (error) {
      activePlayback = null
      void audioCtx.close()
      reject(error instanceof Error ? error : new Error(String(error)))
    }
  })

  return { stopped: stopped || speakGeneration !== myGen }
}

export async function speakAssistantReply(
  text: string,
  voiceId?: string
): Promise<{ ok: boolean; error?: string; providerLabel?: string; stopped?: boolean }> {
  const trimmed = text.trim()
  if (!trimmed) return { ok: false, error: 'Empty reply' }
  if (!window.electronAPI?.aiTts) {
    return { ok: false, error: 'TTS IPC unavailable' }
  }
  stopSpeaking()
  const result = await window.electronAPI.aiTts({
    text: trimmed,
    ...(voiceId ? { voice: voiceId } : {})
  })
  if (!result.ok) return { ok: false, error: result.error }
  try {
    const played = await playTtsBase64(
      result.audioBase64,
      result.mimeType,
      result.sampleRate || 44100
    )
    return { ok: true, providerLabel: result.providerLabel, stopped: played.stopped }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}
