import {
  GROQ_API_BASE,
  GEMINI_API_BASE,
  DEFAULT_OPENROUTER_MODEL,
  type AiProvider
} from './askAI'
import { OPENROUTER_API_BASE } from './openrouter/ask'
import { getProviderApiKey, hasProviderApiKey } from '../ai-settings/store'

export type AiModelOption = {
  id: string
  label: string
  provider: AiProvider
  source: 'api' | 'fallback'
}

type GroqModelsResponse = {
  data?: Array<{ id?: string; object?: string }>
}

type GeminiModelsResponse = {
  models?: Array<{ name?: string; displayName?: string; supportedGenerationMethods?: string[] }>
}

const GROQ_FALLBACK: AiModelOption[] = [
  { id: 'openai/gpt-oss-120b', label: 'openai/gpt-oss-120b', provider: 'groq', source: 'fallback' },
  { id: 'openai/gpt-oss-20b', label: 'openai/gpt-oss-20b', provider: 'groq', source: 'fallback' }
]

const GOOGLE_FALLBACK: AiModelOption[] = [
  {
    id: 'gemini-3.5-flash-lite',
    label: 'gemini-3.5-flash-lite',
    provider: 'google',
    source: 'fallback'
  },
  { id: 'gemini-3.1-flash-lite', label: 'gemini-3.1-flash-lite', provider: 'google', source: 'fallback' },
  { id: 'gemini-3-flash-preview', label: 'gemini-3-flash-preview', provider: 'google', source: 'fallback' }
]

const OPENROUTER_FALLBACK: AiModelOption[] = [
  {
    id: DEFAULT_OPENROUTER_MODEL,
    label: DEFAULT_OPENROUTER_MODEL,
    provider: 'openrouter',
    source: 'fallback'
  }
]

function prettyId(id: string): string {
  return id.replace(/^models\//, '')
}

function isChattyGroqModel(id: string): boolean {
  const lower = id.toLowerCase()
  if (!lower) return false
  if (/whisper|tts|guard|prompt-guard|orpheus|safeguard/.test(lower)) return false
  return true
}

function isGenerativeGemini(model: {
  name?: string
  supportedGenerationMethods?: string[]
}): boolean {
  const methods = model.supportedGenerationMethods ?? []
  if (methods.length && !methods.includes('generateContent')) return false
  const id = prettyId(model.name ?? '')
  if (!id) return false
  const lower = id.toLowerCase()
  // Chat text models only — skip image/computer-use/native-audio previews in the picker.
  if (
    /embedding|aqa|imagen|veo|tts|robotics|image|computer-use|native-audio|tts|lyria|gemma/.test(
      lower
    )
  ) {
    return false
  }
  return lower.startsWith('gemini')
}

async function fetchGroqModels(apiKey: string): Promise<AiModelOption[]> {
  const res = await fetch(`${GROQ_API_BASE}/models`, {
    headers: { authorization: `Bearer ${apiKey}` }
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`Groq models ${res.status}: ${text.slice(0, 200)}`)
  let data: GroqModelsResponse
  try {
    data = JSON.parse(text) as GroqModelsResponse
  } catch {
    throw new Error('Groq models: bad JSON')
  }
  const ids = (data.data ?? [])
    .map((m) => (typeof m.id === 'string' ? m.id.trim() : ''))
    .filter(isChattyGroqModel)
  const unique = [...new Set(ids)].sort((a, b) => a.localeCompare(b))
  return unique.map((id) => ({ id, label: id, provider: 'groq' as const, source: 'api' as const }))
}

async function fetchGoogleModels(apiKey: string): Promise<AiModelOption[]> {
  const url = `${GEMINI_API_BASE}/models`
  const res = await fetch(url, {
    headers: { 'x-goog-api-key': apiKey }
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`Google models ${res.status}: ${text.slice(0, 200)}`)
  let data: GeminiModelsResponse
  try {
    data = JSON.parse(text) as GeminiModelsResponse
  } catch {
    throw new Error('Google models: bad JSON')
  }
  const options: AiModelOption[] = []
  for (const model of data.models ?? []) {
    if (!isGenerativeGemini(model)) continue
    const id = prettyId(model.name ?? '')
    if (!id) continue
    options.push({
      id,
      label: model.displayName ? `${model.displayName} (${id})` : id,
      provider: 'google',
      source: 'api'
    })
  }
  options.sort((a, b) => a.id.localeCompare(b.id))
  return options
}

export type ListModelsResult = {
  ok: true
  models: AiModelOption[]
  hasGroqKey: boolean
  hasGoogleKey: boolean
  hasOpenRouterKey: boolean
  errors: Partial<Record<AiProvider, string>>
}

async function fetchOpenRouterModels(apiKey: string): Promise<AiModelOption[]> {
  const res = await fetch(`${OPENROUTER_API_BASE}/models`, {
    headers: { authorization: `Bearer ${apiKey}` }
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`OpenRouter models ${res.status}: ${text.slice(0, 200)}`)
  let data: { data?: Array<{ id?: string }> }
  try {
    data = JSON.parse(text) as { data?: Array<{ id?: string }> }
  } catch {
    throw new Error('OpenRouter models: bad JSON')
  }
  const ids = (data.data ?? [])
    .map((m) => (typeof m.id === 'string' ? m.id.trim() : ''))
    .filter(Boolean)
  // Prefer free / muse models first in catalog; UI still collapses to OpenRouter name.
  const preferred = ids.filter((id) => /muse-ember|:free$/i.test(id))
  const rest = ids.filter((id) => !preferred.includes(id))
  const ordered = [...new Set([...preferred, ...rest])].slice(0, 40)
  return ordered.map((id) => ({
    id,
    label: id,
    provider: 'openrouter' as const,
    source: 'api' as const
  }))
}

export async function listConfiguredProviderModels(): Promise<ListModelsResult> {
  const hasGroqKey = hasProviderApiKey('groq')
  const hasGoogleKey = hasProviderApiKey('google')
  const hasOpenRouterKey = hasProviderApiKey('openrouter')
  const errors: Partial<Record<AiProvider, string>> = {}
  const models: AiModelOption[] = []

  if (hasGroqKey) {
    const key = getProviderApiKey('groq')
    if (key) {
      try {
        models.push(...(await fetchGroqModels(key)))
      } catch (error) {
        errors.groq = error instanceof Error ? error.message : String(error)
        models.push(...GROQ_FALLBACK)
      }
    }
  }

  if (hasGoogleKey) {
    const key = getProviderApiKey('google')
    if (key) {
      try {
        models.push(...(await fetchGoogleModels(key)))
      } catch (error) {
        errors.google = error instanceof Error ? error.message : String(error)
        models.push(...GOOGLE_FALLBACK)
      }
    }
  }

  if (hasOpenRouterKey) {
    const key = getProviderApiKey('openrouter')
    if (key) {
      try {
        models.push(...(await fetchOpenRouterModels(key)))
      } catch (error) {
        errors.openrouter = error instanceof Error ? error.message : String(error)
        models.push(...OPENROUTER_FALLBACK)
      }
    }
  }

  return { ok: true, models, hasGroqKey, hasGoogleKey, hasOpenRouterKey, errors }
}
