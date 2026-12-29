import { ElevenLabsClient } from '@elevenlabs/elevenlabs-js'
import { elevenLabsApiKey } from './elevenlabsEnv'
import { romanizeSpeechText } from './romanizeSpeech'
import { elevenLabsKeyCandidates } from './tts'

export const ELEVENLABS_STT_MODEL = 'scribe_v3'
export const ELEVENLABS_STT_FALLBACK_MODEL = 'scribe_v2'
export const STT_PROVIDER_LABEL_ELEVENLABS = 'ElevenLabs'

export type SttBackend = 'elevenlabs'

export type SttResult =
  | {
      ok: true
      text: string
      backend: SttBackend
      model: string
      providerLabel: string
    }
  | { ok: false; error: string; status?: number; backend?: SttBackend }

function normalizeFormat(raw?: string | null): string {
  const f = (raw || '').trim().toLowerCase().replace(/^\./, '')
  if (!f) return 'webm'
  if (f.includes('webm')) return 'webm'
  if (f.includes('wav') || f === 'wave') return 'wav'
  if (f.includes('mp3') || f.includes('mpeg')) return 'mp3'
  if (f.includes('ogg') || f.includes('opus')) return 'ogg'
  if (f.includes('m4a') || f.includes('mp4') || f.includes('aac')) return 'm4a'
  if (f.includes('flac')) return 'flac'
  return f.slice(0, 12)
}

function mimeForFormat(format: string): string {
  switch (format) {
    case 'wav':
      return 'audio/wav'
    case 'mp3':
      return 'audio/mpeg'
    case 'ogg':
      return 'audio/ogg'
    case 'm4a':
      return 'audio/mp4'
    case 'flac':
      return 'audio/flac'
    default:
      return 'audio/webm'
  }
}

function languageForStt(language?: string): string | undefined {
  const raw = (language || '').trim().toLowerCase()
  if (!raw || raw === 'auto') return undefined
  if (raw === 'hindi' || raw === 'hi-in' || raw === 'hi') return 'hi'
  if (raw === 'english' || raw === 'en-in' || raw === 'en') return 'en'
  return raw.slice(0, 2)
}

async function transcribeElevenLabs(input: {
  bytes: Buffer
  format: string
  apiKey: string
  language?: string
  model: string
}): Promise<SttResult> {
  const format = normalizeFormat(input.format)
  const client = new ElevenLabsClient({ apiKey: input.apiKey })
  const file = new Blob([new Uint8Array(input.bytes)], { type: mimeForFormat(format) })
  try {
    const request = {
      modelId: input.model,
      file,
      languageCode: languageForStt(input.language),
      tagAudioEvents: false,
      noVerbatim: true,
      timestampsGranularity: 'none' as const
    }
    let result
    try {
      result = await client.speechToText.convert({
        ...request,
        keyterms: ['VOXDEV', 'voxdev', 'hey voxdev', 'hey vox dev']
      })
    } catch (keytermError) {
      const message = keytermError instanceof Error ? keytermError.message : String(keytermError)
      if (!/\b(400|422)\b/.test(message) && !/keyterm/i.test(message)) throw keytermError
      result = await client.speechToText.convert(request)
    }
    const raw = result && typeof result === 'object' && 'text' in result ? String(result.text || '') : ''
    const text = romanizeSpeechText(raw)
    if (!text) return { ok: false, backend: 'elevenlabs', error: 'ElevenLabs STT returned empty transcript' }
    return {
      ok: true,
      text,
      backend: 'elevenlabs',
      model: input.model,
      providerLabel: STT_PROVIDER_LABEL_ELEVENLABS
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    const statusMatch = message.match(/\b(401|403|429|422)\b/)
    return {
      ok: false,
      backend: 'elevenlabs',
      status: statusMatch ? Number(statusMatch[1]) : undefined,
      error: `ElevenLabs STT failed: ${message}`
    }
  }
}

/** Hear the user with ElevenLabs Scribe only. */
export async function transcribeSpeech(input: {
  audioBase64: string
  format?: string
  language?: string
  elevenLabsKeys?: string[]
}): Promise<SttResult> {
  const audioBase64 = (input.audioBase64 || '').trim()
  if (!audioBase64) return { ok: false, error: 'Empty audio for STT' }

  let bytes: Buffer
  try {
    bytes = Buffer.from(audioBase64, 'base64')
  } catch {
    return { ok: false, error: 'Invalid base64 audio' }
  }
  if (bytes.length < 64) {
    return { ok: false, error: 'Audio clip too short. Hold the mic a bit longer, then stop.' }
  }

  const keys = (input.elevenLabsKeys || []).filter(Boolean)
  if (!keys.length) {
    const fromEnv = elevenLabsApiKey()
    if (fromEnv) keys.push(fromEnv)
  }
  if (!keys.length) {
    return { ok: false, error: 'ElevenLabs API key not set' }
  }

  const format = normalizeFormat(input.format)
  let lastError = 'ElevenLabs STT failed'
  for (const apiKey of keys) {
    for (const model of [ELEVENLABS_STT_MODEL, ELEVENLABS_STT_FALLBACK_MODEL]) {
      const result = await transcribeElevenLabs({
        bytes,
        format,
        apiKey,
        language: input.language,
        model
      })
      if (result.ok) return result
      lastError = result.error
      if (result.status === 401 || result.status === 403) break
    }
  }
  return { ok: false, backend: 'elevenlabs', error: lastError }
}

export function elevenLabsSttKeys(...savedKeys: Array<string | null | undefined>): string[] {
  return elevenLabsKeyCandidates(...savedKeys)
}
