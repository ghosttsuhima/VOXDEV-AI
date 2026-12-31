import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const ELEVEN_BASE = 'https://api.elevenlabs.io/v1'
const DEFAULT_VOICE_ID = 'Ms9OTvWb99V6DwRHZn6q'
const DEFAULT_TTS_MODEL = 'eleven_flash_v2_5'
const STT_MODELS = ['scribe_v3', 'scribe_v2']

function envValue(name) {
  const direct = process.env[name]?.trim()
  if (direct) return direct
  const files = [join(ROOT, '.env'), join(ROOT, 'api', '.env')]
  for (const file of files) {
    if (!existsSync(file)) continue
    const text = readFileSync(file, 'utf8')
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim()
      if (!trimmed || trimmed.startsWith('#')) continue
      const eq = trimmed.indexOf('=')
      if (eq < 0) continue
      if (trimmed.slice(0, eq).trim() !== name) continue
      let value = trimmed.slice(eq + 1).trim()
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1).trim()
      }
      if (value) return value
    }
  }
  return ''
}

export function elevenLabsKey() {
  return envValue('ELEVENLABS_API_KEY')
}

export function elevenLabsReady() {
  return Boolean(elevenLabsKey())
}

function voiceId(raw) {
  const given = String(raw || '').trim()
  if (given) return given
  return envValue('ELEVENLABS_VOICE_ID') || DEFAULT_VOICE_ID
}

function mimeForFormat(format) {
  const f = String(format || 'webm').toLowerCase()
  if (f.includes('wav')) return 'audio/wav'
  if (f.includes('mp3') || f.includes('mpeg')) return 'audio/mpeg'
  if (f.includes('ogg') || f.includes('opus')) return 'audio/ogg'
  if (f.includes('m4a') || f.includes('mp4') || f.includes('aac')) return 'audio/mp4'
  if (f.includes('flac')) return 'audio/flac'
  return 'audio/webm'
}

function languageCode(language) {
  const raw = String(language || '').trim().toLowerCase()
  if (!raw || raw === 'auto') return ''
  if (raw === 'hindi' || raw === 'hi-in' || raw === 'hi') return 'hi'
  if (raw === 'english' || raw === 'en-in' || raw === 'en') return 'en'
  return raw.slice(0, 2)
}

function speechLanguage(text) {
  if (/[\u0900-\u097F\u0980-\u09FF]/.test(text)) return 'hi'
  if (/\b(hai|hain|kya|nahi|nahin|mujhe|karo|bolo|theek|acha|accha|kaise|kyun|kyu|mera|meri|aap|tum|yeh|woh|kholo|band)\b/i.test(text)) {
    return 'hi'
  }
  return 'en'
}

async function readError(res) {
  const raw = await res.text()
  try {
    const data = JSON.parse(raw)
    if (typeof data?.detail === 'string') return data.detail
    if (typeof data?.detail?.message === 'string') return data.detail.message
    if (typeof data?.error === 'string') return data.error
  } catch {
    /* keep raw */
  }
  return raw.slice(0, 240) || `ElevenLabs HTTP ${res.status}`
}

function openaiKey() {
  return envValue('OPENAI_API_KEY')
}

function hasUrdu(text) {
  return /[\u0600-\u06FF]/.test(text)
}

async function rewriteUrdu(apiKey, transcript) {
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${apiKey}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify({
      model: 'gpt-4.1-mini',
      temperature: 0,
      max_tokens: 400,
      messages: [
        {
          role: 'system',
          content:
            'Rewrite the user text as Roman Hindi in English letters. Keep the meaning. Do not use Urdu or Devanagari. Reply with only the rewritten sentence.'
        },
        { role: 'user', content: transcript }
      ]
    })
  })
  if (!res.ok) return transcript
  const data = await res.json()
  const text = typeof data?.choices?.[0]?.message?.content === 'string' ? data.choices[0].message.content.trim() : ''
  return text || transcript
}

async function transcribeOpenAi(payload, apiKey, options = {}) {
  const audioBase64 = typeof payload?.audioBase64 === 'string' ? payload.audioBase64.trim() : ''
  if (!audioBase64) {
    const error = new Error('Empty audio for STT')
    error.status = 400
    throw error
  }
  const bytes = Buffer.from(audioBase64, 'base64')
  if (bytes.length < 64) {
    const error = new Error('Audio clip too short. Hold the mic a bit longer, then stop.')
    error.status = 400
    throw error
  }
  const format = typeof payload?.format === 'string' ? payload.format : 'webm'
  const models = ['gpt-4o-mini-transcribe', 'whisper-1']
  let lastError = 'OpenAI STT failed'
  for (const model of models) {
    const form = new FormData()
    form.append('model', model)
    form.append('file', new Blob([bytes], { type: mimeForFormat(format) }), `speech.${format || 'webm'}`)
    form.append('response_format', 'json')
    if (options.language) form.append('language', options.language)
    if (options.prompt) form.append('prompt', options.prompt)
    const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
      method: 'POST',
      headers: { authorization: `Bearer ${apiKey}` },
      body: form
    })
    const raw = await res.text()
    let data = {}
    try {
      data = JSON.parse(raw)
    } catch {
      lastError = `OpenAI STT failed: ${raw.slice(0, 180)}`
      continue
    }
    if (!res.ok) {
      lastError = data?.error?.message || `OpenAI STT failed (${res.status})`
      if (res.status === 401 || res.status === 403) break
      continue
    }
    let text = typeof data?.text === 'string' ? data.text.trim() : ''
    if (!text) {
      lastError = 'OpenAI STT returned empty transcript'
      continue
    }
    if (!options.fastOnly && hasUrdu(text)) text = await rewriteUrdu(apiKey, text)
    return { ok: true, text, backend: 'openai', model, providerLabel: 'OpenAI' }
  }
  const error = new Error(lastError)
  error.status = 502
  throw error
}

export async function confirmTeamWake(payload) {
  const started = Date.now()
  const apiKey = openaiKey()
  if (!apiKey) {
    const error = new Error('OpenAI is not configured on the team server')
    error.status = 503
    throw error
  }
  const wavBase64 = typeof payload?.wavBase64 === 'string' ? payload.wavBase64.trim() : ''
  if (!wavBase64) {
    const error = new Error('Wake clip missing')
    error.status = 400
    throw error
  }
  const heard = await transcribeOpenAi(
    { audioBase64: wavBase64, format: 'wav' },
    apiKey,
    {
      language: 'en',
      prompt: 'The speaker is saying the English wake word voxdev.',
      fastOnly: true
    }
  )
  const normalized = String(heard.text || '')
    .toLowerCase()
    .replace(/[^a-z]+/g, ' ')
    .trim()
  const ok = Boolean(normalized) && !normalized.includes('hey') && (normalized === 'voxdev' || normalized === 'vox dev')
  return { ok, score: ok ? 1 : 0, ms: Date.now() - started, text: heard.text }
}

export async function transcribeTeamSpeech(payload) {
  const openAi = openaiKey()
  if (openAi) {
    try {
      return await transcribeOpenAi(payload, openAi)
    } catch (error) {
      if (!elevenLabsKey()) throw error
    }
  }
  const key = elevenLabsKey()
  if (!key) {
    const error = new Error('Voice is not configured on the team server')
    error.status = 503
    throw error
  }
  const audioBase64 = typeof payload?.audioBase64 === 'string' ? payload.audioBase64.trim() : ''
  if (!audioBase64) {
    const error = new Error('Empty audio for STT')
    error.status = 400
    throw error
  }
  const bytes = Buffer.from(audioBase64, 'base64')
  if (bytes.length < 64) {
    const error = new Error('Audio clip too short. Hold the mic a bit longer, then stop.')
    error.status = 400
    throw error
  }
  const format = typeof payload?.format === 'string' ? payload.format : 'webm'
  const lang = languageCode(payload?.language)
  let lastError = 'ElevenLabs STT failed'
  for (const model of STT_MODELS) {
    const form = new FormData()
    form.append('file', new Blob([bytes], { type: mimeForFormat(format) }), `speech.${format || 'webm'}`)
    form.append('model_id', model)
    form.append('tag_audio_events', 'false')
    form.append('no_verbatim', 'true')
    form.append('timestamps_granularity', 'none')
    if (lang) form.append('language_code', lang)
    const res = await fetch(`${ELEVEN_BASE}/speech-to-text`, {
      method: 'POST',
      headers: { 'xi-api-key': key },
      body: form
    })
    if (!res.ok) {
      lastError = await readError(res)
      if (res.status === 401 || res.status === 403) break
      continue
    }
    const data = await res.json()
    const text = typeof data?.text === 'string' ? data.text.trim() : ''
    if (!text) {
      lastError = 'ElevenLabs STT returned empty transcript'
      continue
    }
    return { ok: true, text, backend: 'elevenlabs', model, providerLabel: 'ElevenLabs' }
  }
  const error = new Error(lastError)
  error.status = 502
  throw error
}

export async function speakTeamText(payload) {
  const key = elevenLabsKey()
  if (!key) {
    const error = new Error('ElevenLabs is not configured on the team server')
    error.status = 503
    throw error
  }
  const text = typeof payload?.text === 'string' ? payload.text.trim() : ''
  if (!text) {
    const error = new Error('Empty text for TTS')
    error.status = 400
    throw error
  }
  const clipped = text.length > 4000 ? text.slice(0, 4000) : text
  const voice = voiceId(payload?.voice)
  const model = (typeof payload?.model === 'string' && payload.model.trim()) || DEFAULT_TTS_MODEL
  const url = `${ELEVEN_BASE}/text-to-speech/${encodeURIComponent(voice)}?output_format=mp3_44100_128`
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'xi-api-key': key,
      'content-type': 'application/json',
      accept: 'audio/mpeg'
    },
    body: JSON.stringify({
      text: clipped,
      model_id: model,
      language_code: speechLanguage(clipped)
    })
  })
  if (!res.ok) {
    const error = new Error(await readError(res))
    error.status = res.status
    throw error
  }
  const buf = Buffer.from(await res.arrayBuffer())
  if (!buf.length) {
    const error = new Error('ElevenLabs returned empty audio')
    error.status = 502
    throw error
  }
  return {
    ok: true,
    audioBase64: buf.toString('base64'),
    mimeType: 'audio/mpeg',
    sampleRate: 44100,
    model,
    voice,
    providerLabel: 'ElevenLabs',
    bytes: buf.length
  }
}
