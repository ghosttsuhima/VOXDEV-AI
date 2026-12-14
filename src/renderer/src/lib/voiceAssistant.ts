/** Browser / Electron Chromium speech recognition (Windows-friendly, no extra deps). */
type SpeechRecognitionCtor = new () => SpeechRecognitionLike

type SpeechRecognitionLike = {
  continuous: boolean
  interimResults: boolean
  lang: string
  onresult: ((event: SpeechRecognitionEventLike) => void) | null
  onerror: ((event: { error?: string }) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}

type SpeechRecognitionEventLike = {
  resultIndex: number
  results: ArrayLike<{
    isFinal: boolean
    0: { transcript: string }
  }>
}

export type VoiceListenHandle = {
  stop: () => void
}

export function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  const w = window as Window & {
    SpeechRecognition?: SpeechRecognitionCtor
    webkitSpeechRecognition?: SpeechRecognitionCtor
  }
  return w.SpeechRecognition || w.webkitSpeechRecognition || null
}

export function isSpeechRecognitionSupported(): boolean {
  return Boolean(getSpeechRecognitionCtor())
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

export function startVoiceDictation(options: {
  lang?: string
  onPartial?: (text: string) => void
  onFinal: (text: string) => void
  onError?: (message: string) => void
  onEnd?: () => void
}): VoiceListenHandle | { error: string } {
  const Ctor = getSpeechRecognitionCtor()
  if (!Ctor) {
    return {
      error:
        'Speech recognition is not available in this Chromium build. Type your message, or enable Web Speech.'
    }
  }

  const recognition = new Ctor()
  recognition.continuous = false
  recognition.interimResults = true
  recognition.lang = options.lang && options.lang !== 'Auto' ? options.lang : 'en-IN'

  recognition.onresult = (event) => {
    let interim = ''
    let finalText = ''
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const piece = event.results[i][0]?.transcript || ''
      if (event.results[i].isFinal) finalText += piece
      else interim += piece
    }
    if (interim && options.onPartial) options.onPartial(interim.trim())
    if (finalText.trim()) options.onFinal(finalText.trim())
  }

  recognition.onerror = (event) => {
    const code = event.error || 'speech-error'
    if (code === 'aborted' || code === 'no-speech') {
      options.onEnd?.()
      return
    }
    options.onError?.(
      code === 'not-allowed'
        ? 'Microphone permission denied for speech recognition.'
        : `Speech recognition error: ${code}`
    )
  }

  recognition.onend = () => {
    options.onEnd?.()
  }

  try {
    recognition.start()
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) }
  }

  return {
    stop: () => {
      try {
        recognition.stop()
      } catch {
        try {
          recognition.abort()
        } catch {
          /* ignore */
        }
      }
    }
  }
}

/** Decode base64 s16le mono PCM and play via Web Audio. */
export async function playPcmBase64(
  audioBase64: string,
  sampleRate = 44100
): Promise<void> {
  const binary = atob(audioBase64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)

  // Ensure even length for Int16 samples.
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
  await new Promise<void>((resolve, reject) => {
    source.onended = () => {
      void audioCtx.close().finally(resolve)
    }
    try {
      source.start(0)
    } catch (error) {
      void audioCtx.close()
      reject(error instanceof Error ? error : new Error(String(error)))
    }
  })
}

export async function speakAssistantReply(
  text: string,
  voiceId?: string
): Promise<{ ok: boolean; error?: string; providerLabel?: string }> {
  const trimmed = text.trim()
  if (!trimmed) return { ok: false, error: 'Empty reply' }
  if (!window.electronAPI?.aiTts) {
    return { ok: false, error: 'TTS IPC unavailable' }
  }
  const result = await window.electronAPI.aiTts({
    text: trimmed,
    ...(voiceId ? { voice: voiceId } : {})
  })
  if (!result.ok) return { ok: false, error: result.error }
  try {
    await playPcmBase64(result.audioBase64, result.sampleRate || 44100)
    return { ok: true, providerLabel: result.providerLabel }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}
