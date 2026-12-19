import {
  ELEVENLABS_MODEL,
  ELEVENLABS_OUTPUT_FORMAT,
  ELEVENLABS_PROVIDER_LABEL,
  elevenLabsApiKey,
  elevenLabsModelChain,
  elevenLabsVoiceId,
  isElevenLabsApiKey,
  resolveElevenLabsVoiceId
} from './elevenlabsEnv'

export const ELEVENLABS_VOICE_MODEL = ELEVENLABS_MODEL
export const ELEVENLABS_VOICE_PROVIDER_LABEL = ELEVENLABS_PROVIDER_LABEL
export const ELEVENLABS_MP3_SAMPLE_RATE = 44100

/** Kept so older settings snapshots still type-check. */
export const HEYGEN_DEFAULT_VOICES = [elevenLabsVoiceId()] as const
export const HEYGEN_VOICE_PROVIDER_LABEL = ELEVENLABS_PROVIDER_LABEL
export const HEYGEN_VOICE_TURBO_MODEL = ELEVENLABS_MODEL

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

/**
 * Encrypted ElevenLabs slot first, then `.env` from cwd or a known project root,
 * then a saved voice key only when that voice key is itself an ElevenLabs key.
 */
export function resolveElevenLabsApiKey(
  savedVoiceKey?: string | null,
  savedElevenKey?: string | null
): string | null {
  const dedicated = savedElevenKey?.trim() || ''
  if (dedicated && isElevenLabsApiKey(dedicated)) return dedicated
  const fromEnv = elevenLabsApiKey()?.trim() || ''
  if (fromEnv && isElevenLabsApiKey(fromEnv)) return fromEnv
  const saved = savedVoiceKey?.trim() || ''
  if (saved && isElevenLabsApiKey(saved)) return saved
  return null
}

function errorMessage(status: number, body: string): string {
  try {
    const parsed = JSON.parse(body) as {
      detail?: { message?: string; status?: string } | string
      message?: string
    }
    if (typeof parsed.detail === 'string' && parsed.detail.trim()) return parsed.detail
    if (parsed.detail && typeof parsed.detail === 'object' && parsed.detail.message) {
      return parsed.detail.message
    }
    if (parsed.message) return parsed.message
  } catch {
    /* keep raw */
  }
  return body.slice(0, 400) || `TTS HTTP ${status}`
}

function isMissingModel(status: number, message: string): boolean {
  const lower = message.toLowerCase()
  return (
    (status === 400 || status === 404) &&
    lower.includes('model') &&
    (lower.includes('does not exist') || lower.includes('not found') || lower.includes('invalid'))
  )
}

function isMissingVoice(status: number, message: string): boolean {
  const lower = message.toLowerCase()
  return status === 404 && lower.includes('voice')
}

async function requestSpeech(input: {
  apiKey: string
  voice: string
  model: string
  text: string
}): Promise<{ ok: true; buf: Buffer } | { ok: false; status: number; error: string }> {
  let res: Response
  try {
    res = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(input.voice)}?output_format=${ELEVENLABS_OUTPUT_FORMAT}`,
      {
        method: 'POST',
        headers: {
          'xi-api-key': input.apiKey,
          'content-type': 'application/json',
          accept: 'audio/mpeg'
        },
        body: JSON.stringify({
          text: input.text,
          model_id: input.model
        })
      }
    )
  } catch (error) {
    return {
      ok: false,
      status: 0,
      error: error instanceof Error ? error.message : String(error)
    }
  }

  const buf = Buffer.from(await res.arrayBuffer())
  if (!res.ok) {
    return { ok: false, status: res.status, error: errorMessage(res.status, buf.toString('utf8')) }
  }
  if (!buf.length) return { ok: false, status: res.status, error: 'ElevenLabs returned empty audio' }
  return { ok: true, buf }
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

  const clipped = text.length > 2500 ? `${text.slice(0, 2500)}…` : text
  const voices = [...new Set([resolveElevenLabsVoiceId(input.voice), elevenLabsVoiceId()])]
  const models = elevenLabsModelChain(input.model)
  let lastError = 'ElevenLabs TTS failed'
  let lastStatus: number | undefined

  for (const model of models) {
    for (const voice of voices) {
      const result = await requestSpeech({ apiKey, voice, model, text: clipped })
      if (result.ok) {
        return {
          ok: true,
          audioBase64: result.buf.toString('base64'),
          mimeType: 'audio/mpeg',
          sampleRate: ELEVENLABS_MP3_SAMPLE_RATE,
          model,
          voice,
          providerLabel: ELEVENLABS_PROVIDER_LABEL,
          bytes: result.buf.length
        }
      }
      lastError = result.error
      lastStatus = result.status || undefined
      if (result.status === 401 || result.status === 403) {
        return { ok: false, error: lastError, status: result.status }
      }
      if (isMissingVoice(result.status, result.error)) continue
      if (isMissingModel(result.status, result.error)) break
      return { ok: false, error: lastError, status: lastStatus }
    }
  }

  return { ok: false, error: lastError, status: lastStatus }
}
