import {
  GROQ_API_BASE,
  GEMINI_API_BASE,
  DEFAULT_OPENROUTER_MODEL,
  type AiProvider
} from './askAI'
import { OPENROUTER_API_BASE } from './openrouter/ask'
import { GLM_FLASH_NVIDIA_MODEL, NVIDIA_API_BASE } from './nvidia/ask'
import { getProviderApiKey, hasProviderApiKey } from '../ai-settings/store'
import { TEAM_KEY, providerFetch, teamProviderReady } from './teamApi'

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

const OPENROUTER_LABELS: Record<string, string> = {
  'prime-intellect/intellect-4:free': 'INTELLECT-4 (prime-intellect/intellect-4:free)',
  'prime-intellect/intellect-4': 'INTELLECT-4 (prime-intellect/intellect-4)',
  'langchain/raven-1:free': 'RAVEN-1 (langchain/raven-1:free)',
  'scaledown/toolcall-fast:free': 'Toolcall Fast (scaledown/toolcall-fast:free)',
  'scaledown/toolcall:free': 'Toolcall 2 (scaledown/toolcall:free)',
  '~recursive/flint-latest:free': 'Flint Latest (~recursive/flint-latest:free)',
  'recursive/flint-v1.1:free': 'Flint 1.1 (recursive/flint-v1.1:free)',
  'antdigital/lingdt-decision-fast-1.0:free':
    'LingDT Decision Fast (antdigital/lingdt-decision-fast-1.0:free)',
  'liquid/lfm-3-1.7b:free': 'LFM3-1.7B (liquid/lfm-3-1.7b:free)'
}

const NVIDIA_FALLBACK: AiModelOption[] = [
  {
    id: GLM_FLASH_NVIDIA_MODEL,
    label: 'GLM-5.3-Flash (z-ai/glm-5.3-flash)',
    provider: 'nvidia',
    source: 'fallback'
  }
]

const OPENROUTER_PREFERRED_IDS = [
  'prime-intellect/intellect-4:free',
  'prime-intellect/intellect-4',
  'langchain/raven-1:free',
  'scaledown/toolcall-fast:free',
  'scaledown/toolcall:free',
  '~recursive/flint-latest:free',
  'recursive/flint-v1.1:free',
  'antdigital/lingdt-decision-fast-1.0:free',
  'liquid/lfm-3-1.7b:free',
  'openrouter/free'
]

const OPENROUTER_FALLBACK: AiModelOption[] = [
  ...Object.entries(OPENROUTER_LABELS).map(([id, label]) => ({
    id,
    label,
    provider: 'openrouter' as const,
    source: 'fallback' as const
  })),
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
  const res = await providerFetch({
    url: `${GROQ_API_BASE}/models`,
    apiKey,
    method: 'GET',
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
  const res = await providerFetch({
    url,
    apiKey,
    method: 'GET',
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
  hasNvidiaKey: boolean
  errors: Partial<Record<AiProvider, string>>
}

async function fetchOpenRouterModels(apiKey: string): Promise<AiModelOption[]> {
  const res = await providerFetch({
    url: `${OPENROUTER_API_BASE}/models`,
    apiKey,
    method: 'GET',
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
    .filter((id) => id && id !== 'meta/muse-ember-1.1:free' && id !== 'meta/muse-ember-1.1')
  const preferred = OPENROUTER_PREFERRED_IDS.filter(
    (id) => ids.includes(id) || id !== 'openrouter/free'
  )
  const rest = ids.filter((id) => !OPENROUTER_PREFERRED_IDS.includes(id))
  const ordered = [...new Set([...preferred, ...rest])].slice(0, 40)
  return ordered.map((id) => ({
    id,
    label: OPENROUTER_LABELS[id] || id,
    provider: 'openrouter' as const,
    source: 'api' as const
  }))
}

async function fetchNvidiaModels(apiKey: string): Promise<AiModelOption[]> {
  const res = await providerFetch({
    url: `${NVIDIA_API_BASE}/models`,
    apiKey,
    method: 'GET',
    headers: { authorization: `Bearer ${apiKey}` }
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`NVIDIA models ${res.status}: ${text.slice(0, 200)}`)
  let data: { data?: Array<{ id?: string }> }
  try {
    data = JSON.parse(text) as { data?: Array<{ id?: string }> }
  } catch {
    throw new Error('NVIDIA models: bad JSON')
  }
  const ids = (data.data ?? [])
    .map((m) => (typeof m.id === 'string' ? m.id.trim() : ''))
    .filter(Boolean)
  const preferred = ids.includes(GLM_FLASH_NVIDIA_MODEL)
    ? [GLM_FLASH_NVIDIA_MODEL, ...ids.filter((id) => id !== GLM_FLASH_NVIDIA_MODEL)]
    : [GLM_FLASH_NVIDIA_MODEL, ...ids]
  return [...new Set(preferred)].slice(0, 40).map((id) => ({
    id,
    label: id === GLM_FLASH_NVIDIA_MODEL ? 'GLM-5.3-Flash (z-ai/glm-5.3-flash)' : id,
    provider: 'nvidia' as const,
    source: 'api' as const
  }))
}

async function loadProviderModels(
  provider: AiProvider,
  fetchModels: (apiKey: string) => Promise<AiModelOption[]>,
  fallback: AiModelOption[]
): Promise<{ models: AiModelOption[]; error?: string }> {
  const key = getProviderApiKey(provider) || (teamProviderReady(provider) ? TEAM_KEY : null)
  if (!key) return { models: [] }
  try {
    return { models: await fetchModels(key) }
  } catch (error) {
    return {
      models: fallback,
      error: error instanceof Error ? error.message : String(error)
    }
  }
}

export async function listConfiguredProviderModels(): Promise<ListModelsResult> {
  const hasGroqKey = hasProviderApiKey('groq')
  const hasGoogleKey = hasProviderApiKey('google')
  const hasOpenRouterKey = hasProviderApiKey('openrouter')
  const hasNvidiaKey = hasProviderApiKey('nvidia')
  const errors: Partial<Record<AiProvider, string>> = {}

  const emptyLoad: Promise<{ models: AiModelOption[]; error?: string }> = Promise.resolve({
    models: []
  })
  const [groq, google, openrouter, nvidia] = await Promise.all([
    hasGroqKey ? loadProviderModels('groq', fetchGroqModels, GROQ_FALLBACK) : emptyLoad,
    hasGoogleKey ? loadProviderModels('google', fetchGoogleModels, GOOGLE_FALLBACK) : emptyLoad,
    hasOpenRouterKey
      ? loadProviderModels('openrouter', fetchOpenRouterModels, OPENROUTER_FALLBACK)
      : emptyLoad,
    hasNvidiaKey ? loadProviderModels('nvidia', fetchNvidiaModels, NVIDIA_FALLBACK) : emptyLoad
  ])

  if (groq.error) errors.groq = groq.error
  if (google.error) errors.google = google.error
  if (openrouter.error) errors.openrouter = openrouter.error
  if (nvidia.error) errors.nvidia = nvidia.error

  return {
    ok: true,
    models: [...groq.models, ...google.models, ...openrouter.models, ...nvidia.models],
    hasGroqKey,
    hasGoogleKey,
    hasOpenRouterKey,
    hasNvidiaKey,
    errors
  }
}
