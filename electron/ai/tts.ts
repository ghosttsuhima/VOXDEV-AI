import { OPENROUTER_API_BASE } from './openrouter/ask'

/** HeyGen Voice Turbo is exposed through OpenRouter’s speech API (not a native HeyGen sk- key). */
export const HEYGEN_VOICE_TURBO_MODEL = 'heygen/heygen-voice-1-turbo'
export const HEYGEN_VOICE_PROVIDER_LABEL = 'HeyGen Voice Turbo (via OpenRouter)'
export const HEYGEN_PCM_SAMPLE_RATE = 44100

export const HEYGEN_DEFAULT_VOICES = [
  'nadine',
  'tabitha',
  'bram',
  'gareth',
  'noelle',
  'meredith',
  'sabrina',
  'lucian',
  'weston',
  'vincent'
] as const

export type HeygenVoiceId = (typeof HEYGEN_DEFAULT_VOICES)[number]

export type TtsResult =
  | {
      ok: true
      /** Raw PCM (s16le mono) as base64 — play at HEYGEN_PCM_SAMPLE_RATE. */
      audioBase64: string
      mimeType: string
      sampleRate: number
      model: string
      voice: string
      providerLabel: string
      bytes: number
    }
  | { ok: false; error: string; status?: number }

export function normalizeHeygenVoiceId(raw?: string | null): HeygenVoiceId {
  const v = (raw || '').trim().toLowerCase()
  if ((HEYGEN_DEFAULT_VOICES as readonly string[]).includes(v)) return v as HeygenVoiceId
  return 'nadine'
}

/**
 * Synthesize speech via OpenRouter `/api/v1/audio/speech` with HeyGen Voice Turbo.
 * Success body is raw PCM bytes (44.1 kHz mono); errors are JSON.
 */
export async function synthesizeHeygenVoiceTurbo(input: {
  text: string
  apiKey: string
  voice?: string
  model?: string
}): Promise<TtsResult> {
  const text = input.text.trim()
  if (!text) return { ok: false, error: 'Empty text for TTS' }
  const apiKey = input.apiKey.trim()
  if (!apiKey) return { ok: false, error: 'Voice API key not set' }

  // HeyGen via OpenRouter: max ~5k–10k chars; keep replies speakable.
  const clipped = text.length > 4500 ? `${text.slice(0, 4500)}…` : text
  const voice = normalizeHeygenVoiceId(input.voice)
  const model = (input.model || HEYGEN_VOICE_TURBO_MODEL).trim() || HEYGEN_VOICE_TURBO_MODEL

  let res: Response
  try {
    res = await fetch(`${OPENROUTER_API_BASE}/audio/speech`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey}`,
        'HTTP-Referer': 'https://github.com/ghosttsuhima/VOXDEV-AI',
        'X-Title': 'VOXDEV-AI'
      },
      body: JSON.stringify({
        model,
        input: clipped,
        voice,
        response_format: 'pcm',
        provider: { only: ['heygen'] }
      })
    })
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error)
    }
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase()
  const buf = Buffer.from(await res.arrayBuffer())

  if (!res.ok) {
    let message = `TTS HTTP ${res.status}`
    try {
      const parsed = JSON.parse(buf.toString('utf8')) as {
        error?: { message?: string }
        message?: string
      }
      message = parsed.error?.message || parsed.message || message
    } catch {
      message = buf.toString('utf8').slice(0, 400) || message
    }
    if (res.status === 401 || res.status === 403) {
      message = `Voice auth failed (${res.status}). Check the HeyGen Voice Turbo / OpenRouter key in settings.`
    }
    return { ok: false, error: message, status: res.status }
  }

  if (!buf.length) {
    return { ok: false, error: 'TTS returned empty audio', status: res.status }
  }

  // Timed/JSON responses would be application/json — we request raw PCM only.
  if (contentType.includes('application/json')) {
    return {
      ok: false,
      error: 'Unexpected JSON TTS response (expected raw PCM)',
      status: res.status
    }
  }

  return {
    ok: true,
    audioBase64: buf.toString('base64'),
    mimeType: contentType.includes('audio') ? contentType : 'audio/pcm',
    sampleRate: HEYGEN_PCM_SAMPLE_RATE,
    model,
    voice,
    providerLabel: HEYGEN_VOICE_PROVIDER_LABEL,
    bytes: buf.length
  }
}
