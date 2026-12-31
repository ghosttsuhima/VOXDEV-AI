import { ElevenLabsClient } from '@elevenlabs/elevenlabs-js'
import {
  ELEVENLABS_MODEL,
  ELEVENLABS_OUTPUT_FORMAT,
  ELEVENLABS_PROVIDER_LABEL,
  elevenLabsApiKey,
  resolveElevenLabsVoiceId
} from './elevenlabsEnv'
import { romanizeSpeechText, speechLanguageCode } from './romanizeSpeech'
import { getPrefs } from '../appSettings/store'
import { voiceLanguageCode } from '../../shared/appPrefs'

export const ELEVENLABS_VOICE_MODEL = ELEVENLABS_MODEL
export const ELEVENLABS_VOICE_PROVIDER_LABEL = ELEVENLABS_PROVIDER_LABEL

export type TtsResult =
  | {
      ok: true
      audioBase64: string
      mimeType: string
      sampleRate: number
      model: string
      voice: string
      providerLabel: string
      bytes: number
    }
  | { ok: false; error: string; status?: number }

export function isElevenLabsKey(raw: string): boolean {
  return raw.startsWith('sk_') && !raw.startsWith('sk-or-')
}

/** `.env` first. A saved voice key is used only when it is an ElevenLabs key. */
export function resolveElevenLabsApiKey(savedVoiceKey?: string | null): string | null {
  const fromEnv = elevenLabsApiKey()
  if (fromEnv) return fromEnv
  const saved = savedVoiceKey?.trim() || ''
  if (saved && isElevenLabsKey(saved)) return saved
  return null
}

/** Unique ElevenLabs keys to try, `.env` first, then saved ElevenLabs keys. */
export function elevenLabsKeyCandidates(...savedKeys: Array<string | null | undefined>): string[] {
  const keys: string[] = []
  const fromEnv = elevenLabsApiKey()
  if (fromEnv) keys.push(fromEnv)
  for (const raw of savedKeys) {
    const saved = raw?.trim() || ''
    if (saved && isElevenLabsKey(saved) && !keys.includes(saved)) keys.push(saved)
  }
  return keys
}

export async function synthesizeElevenLabs(input: {
  text: string
  apiKey: string
  voice?: string
  model?: string
}): Promise<TtsResult> {
  const text = input.text.trim()
  if (!text) return { ok: false, error: 'Empty text for TTS' }
  const apiKey = input.apiKey.trim()
  if (!apiKey) return { ok: false, error: 'ElevenLabs API key not set' }

  const clipped = romanizeSpeechText(text.length > 4000 ? text.slice(0, 4000) : text)
  const voice = resolveElevenLabsVoiceId(input.voice)
  const model = (input.model || ELEVENLABS_MODEL).trim() || ELEVENLABS_MODEL
  const client = new ElevenLabsClient({ apiKey })
  const prefs = getPrefs()
  const languageCode = voiceLanguageCode(prefs.voiceLanguage) || speechLanguageCode(clipped)

  const speechRequest = {
    text: clipped,
    modelId: model,
    outputFormat: ELEVENLABS_OUTPUT_FORMAT,
    languageCode,
    // ElevenLabs accepts 0.7–1.2 and keeps the pitch natural.
    ...(prefs.voiceSpeed !== 1 ? { voiceSettings: { speed: prefs.voiceSpeed } } : {})
  }

  let audioStream: ReadableStream<Uint8Array>
  try {
    audioStream = await client.textToSpeech.convert(voice, speechRequest)
  } catch (convertError) {
    try {
      audioStream = await client.textToSpeech.stream(voice, {
        ...speechRequest,
        optimizeStreamingLatency: 0
      })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      const convertMessage = convertError instanceof Error ? convertError.message : String(convertError)
      return { ok: false, error: message || convertMessage }
    }
  }

  const chunks: Buffer[] = []
  try {
    const reader = audioStream.getReader()
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (value) chunks.push(Buffer.from(value))
    }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }

  const buf = Buffer.concat(chunks)
  if (!buf.length) return { ok: false, error: 'ElevenLabs returned empty audio' }

  return {
    ok: true,
    audioBase64: buf.toString('base64'),
    mimeType: 'audio/mpeg',
    sampleRate: 44100,
    model,
    voice,
    providerLabel: ELEVENLABS_PROVIDER_LABEL,
    bytes: buf.length
  }
}
