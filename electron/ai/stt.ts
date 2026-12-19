import { GROQ_API_BASE } from './askAI'
import { OPENROUTER_API_BASE } from './openrouter/ask'
import { containsArabicScript, preferHindiOrEnglish } from './hindiScript'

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
      language?: string
    }
  | { ok: false; error: string; status?: number; backend?: SttBackend }

const HINDI_ENGLISH_PROMPT =
  'The speaker is using Hindi or English. Write Hindi in Devanagari script. Never use Urdu or Arabic script.'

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
  form.append('response_format', 'verbose_json')
  form.append('temperature', '0')
  form.append('prompt', HINDI_ENGLISH_PROMPT)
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
  let parsed: { text?: string; language?: string; error?: { message?: string } }
  try {
    parsed = JSON.parse(bodyText) as { text?: string; language?: string; error?: { message?: string } }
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
    providerLabel: STT_PROVIDER_LABEL_GROQ,
    language: typeof parsed.language === 'string' ? parsed.language : undefined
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
        prompt: HINDI_ENGLISH_PROMPT,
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
  let parsed: { text?: string; language?: string; error?: { message?: string }; message?: string }
  try {
    parsed = JSON.parse(bodyText) as {
      text?: string
      language?: string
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
    providerLabel: STT_PROVIDER_LABEL_OPENROUTER,
    language: typeof parsed.language === 'string' ? parsed.language : undefined
  }
}

function normalizeSttLanguage(raw: string): string | undefined {
  if (!raw || raw === 'Auto') return undefined
  const value = raw.toLowerCase()
  if (value === 'hindi' || value === 'hi-in' || value === 'hi') return 'hi'
  if (value === 'english' || value === 'en-in' || value === 'en') return 'en'
  return value.slice(0, 2)
}

function looksLikeUrdu(result: Extract<SttResult, { ok: true }>): boolean {
  const lang = (result.language || '').toLowerCase()
  return lang === 'ur' || lang === 'urdu' || lang === 'ar' || containsArabicScript(result.text)
}

function withHindiScript(result: Extract<SttResult, { ok: true }>): Extract<SttResult, { ok: true }> {
  const text = preferHindiOrEnglish(result.text)
  return { ...result, text, language: 'hi' }
}

async function transcribeOnce(input: {
  bytes: Buffer
  format: string
  language?: string
  groqApiKey?: string | null
  openRouterApiKey?: string | null
}): Promise<SttResult> {
  const errors: string[] = []

  if (input.groqApiKey?.trim()) {
    const groq = await transcribeGroq({
      bytes: input.bytes,
      format: input.format,
      apiKey: input.groqApiKey.trim(),
      language: input.language
    })
    if (groq.ok) return groq
    errors.push(groq.error)
  }

  if (input.openRouterApiKey?.trim()) {
    const or = await transcribeOpenRouter({
      bytes: input.bytes,
      format: input.format,
      apiKey: input.openRouterApiKey.trim(),
      language: input.language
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
  const requested = (input.language || '').trim()
  const language = normalizeSttLanguage(requested)

  const first = await transcribeOnce({
    bytes,
    format,
    language,
    groqApiKey: input.groqApiKey,
    openRouterApiKey: input.openRouterApiKey
  })
  if (!first.ok) return first

  if (!looksLikeUrdu(first)) return first

  if (language !== 'hi') {
    const hindi = await transcribeOnce({
      bytes,
      format,
      language: 'hi',
      groqApiKey: input.groqApiKey,
      openRouterApiKey: input.openRouterApiKey
    })
    if (hindi.ok && !looksLikeUrdu(hindi)) return hindi
    if (hindi.ok) return withHindiScript(hindi)
  }

  return withHindiScript(first)
}
