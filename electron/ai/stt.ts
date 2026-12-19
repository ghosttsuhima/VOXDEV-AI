import { GROQ_API_BASE } from './askAI'
import { OPENROUTER_API_BASE } from './openrouter/ask'

export const GROQ_WHISPER_MODEL = 'whisper-large-v3-turbo'
export const OPENROUTER_WHISPER_MODEL = 'openai/whisper-large-v3'
export const STT_PROVIDER_LABEL_GROQ = 'Groq Whisper'
export const STT_PROVIDER_LABEL_OPENROUTER = 'OpenRouter Whisper'

export type SttBackend = 'groq' | 'openrouter'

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

async function transcribeGroq(input: {
  bytes: Buffer
  format: string
  apiKey: string
  language?: string
}): Promise<SttResult> {
  const format = normalizeFormat(input.format)
  const filename = `voice.${format}`
  const form = new FormData()
  const blob = new Blob([new Uint8Array(input.bytes)], { type: mimeForFormat(format) })
  form.append('file', blob, filename)
  form.append('model', GROQ_WHISPER_MODEL)
  form.append('response_format', 'json')
  form.append('temperature', '0')
  if (input.language) form.append('language', input.language)

  let res: Response
  try {
    res = await fetch(`${GROQ_API_BASE}/audio/transcriptions`, {
      method: 'POST',
      headers: { authorization: `Bearer ${input.apiKey}` },
      body: form
    })
  } catch (error) {
    return {
      ok: false,
      backend: 'groq',
      error: error instanceof Error ? error.message : String(error)
    }
  }

  const bodyText = await res.text()
  let parsed: { text?: string; error?: { message?: string } }
  try {
    parsed = JSON.parse(bodyText) as { text?: string; error?: { message?: string } }
  } catch {
    return {
      ok: false,
      backend: 'groq',
      status: res.status,
      error: `Groq STT bad response ${res.status}: ${bodyText.slice(0, 240)}`
    }
  }

  if (!res.ok) {
    const msg = parsed.error?.message || bodyText.slice(0, 240)
    return {
      ok: false,
      backend: 'groq',
      status: res.status,
      error:
        res.status === 401 || res.status === 403
          ? `Groq Whisper auth failed (${res.status}).`
          : `Groq Whisper failed (${res.status}): ${msg}`
    }
  }

  const text = typeof parsed.text === 'string' ? parsed.text.trim() : ''
  if (!text) {
    return { ok: false, backend: 'groq', error: 'Groq Whisper returned empty transcript' }
  }
  return {
    ok: true,
    text,
    backend: 'groq',
    model: GROQ_WHISPER_MODEL,
    providerLabel: STT_PROVIDER_LABEL_GROQ
  }
}

async function transcribeOpenRouter(input: {
  bytes: Buffer
  format: string
  apiKey: string
  language?: string
}): Promise<SttResult> {
  const format = normalizeFormat(input.format)
  let res: Response
  try {
    res = await fetch(`${OPENROUTER_API_BASE}/audio/transcriptions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${input.apiKey}`,
        'HTTP-Referer': 'https://github.com/ghosttsuhima/VOXDEV-AI',
        'X-Title': 'VOXDEV-AI'
      },
      body: JSON.stringify({
        model: OPENROUTER_WHISPER_MODEL,
        input_audio: {
          data: input.bytes.toString('base64'),
          format
        },
        ...(input.language ? { language: input.language } : {}),
        response_format: 'json'
      })
    })
  } catch (error) {
    return {
      ok: false,
      backend: 'openrouter',
      error: error instanceof Error ? error.message : String(error)
    }
  }

  const bodyText = await res.text()
  let parsed: { text?: string; error?: { message?: string }; message?: string }
  try {
    parsed = JSON.parse(bodyText) as {
      text?: string
      error?: { message?: string }
      message?: string
    }
  } catch {
    return {
      ok: false,
      backend: 'openrouter',
      status: res.status,
      error: `OpenRouter STT bad response ${res.status}: ${bodyText.slice(0, 240)}`
    }
  }

  if (!res.ok) {
    const msg = parsed.error?.message || parsed.message || bodyText.slice(0, 240)
    return {
      ok: false,
      backend: 'openrouter',
      status: res.status,
      error:
        res.status === 401 || res.status === 403
          ? `OpenRouter STT auth failed (${res.status}).`
          : `OpenRouter STT failed (${res.status}): ${msg}`
    }
  }

  const text = typeof parsed.text === 'string' ? parsed.text.trim() : ''
  if (!text) {
    return { ok: false, backend: 'openrouter', error: 'OpenRouter STT returned empty transcript' }
  }
  return {
    ok: true,
    text,
    backend: 'openrouter',
    model: OPENROUTER_WHISPER_MODEL,
    providerLabel: STT_PROVIDER_LABEL_OPENROUTER
  }
}

/**
 * Prefer Groq Whisper (existing KeepGroq key), then OpenRouter Whisper
 * (voice.key or chat openrouter.key). Never uses Chromium Web Speech.
 */
export async function transcribeSpeech(input: {
  audioBase64: string
  format?: string
  language?: string
  groqApiKey?: string | null
  openRouterApiKey?: string | null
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
    return { ok: false, error: 'Audio clip too short — hold the mic a bit longer, then stop.' }
  }

  const format = normalizeFormat(input.format)
  const language =
    input.language && input.language !== 'Auto' ? input.language.trim().slice(0, 8) : undefined

  const errors: string[] = []

  if (input.groqApiKey?.trim()) {
    const groq = await transcribeGroq({
      bytes,
      format,
      apiKey: input.groqApiKey.trim(),
      language
    })
    if (groq.ok) return groq
    errors.push(groq.error)
  }

  if (input.openRouterApiKey?.trim()) {
    const or = await transcribeOpenRouter({
      bytes,
      format,
      apiKey: input.openRouterApiKey.trim(),
      language
    })
    if (or.ok) return or
    errors.push(or.error)
  }

  if (!input.groqApiKey?.trim() && !input.openRouterApiKey?.trim()) {
    return {
      ok: false,
      error:
        'No STT key available. Save a Groq key (Whisper) or OpenRouter key, then try voice again.'
    }
  }

  return {
    ok: false,
    error: errors.filter(Boolean).join(' · ') || 'STT failed'
  }
}
