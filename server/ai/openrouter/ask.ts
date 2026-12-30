import type { Msg, Reply } from '../askAI'
import { isFlintCodingModel } from '../builtinAgents'
import { getVoxdevSystem } from '../loadRules'
import { providerFetch } from '../teamApi'

export const OPENROUTER_API_BASE = 'https://openrouter.ai/api/v1'
/** Picks a model that is free right now. Muse Ember's free slug was withdrawn. */
export const DEFAULT_OPENROUTER_MODEL = 'openrouter/free'
export const INTELLECT_4_OPENROUTER_MODEL = 'prime-intellect/intellect-4:free'
export const INTELLECT_4_PAID_OPENROUTER_MODEL = 'prime-intellect/intellect-4'
export const RAVEN_1_OPENROUTER_MODEL = 'langchain/raven-1:free'
export const TOOLCALL_FAST_OPENROUTER_MODEL = 'scaledown/toolcall-fast:free'
export const TOOLCALL_OPENROUTER_MODEL = 'scaledown/toolcall:free'
export const FLINT_LATEST_OPENROUTER_MODEL = '~recursive/flint-latest:free'
export const FLINT_11_OPENROUTER_MODEL = 'recursive/flint-v1.1:free'
export const LINGDT_OPENROUTER_MODEL = 'antdigital/lingdt-decision-fast-1.0:free'
export const LFM3_OPENROUTER_MODEL = 'liquid/lfm-3-1.7b:free'

/** Free route was withdrawn; OpenRouter answers it with 404. */
const RETIRED_OPENROUTER_MODELS = new Set([
  'meta/muse-ember-1.1:free',
  'meta/muse-ember-1.1'
])

export function normalizeOpenRouterModel(model: string): string {
  const id = model.trim()
  if (!id || RETIRED_OPENROUTER_MODELS.has(id)) return DEFAULT_OPENROUTER_MODEL
  return id
}

type OpenRouterResponse = {
  choices?: Array<{
    message?: {
      content?: string | Array<{ type?: string; text?: string }>
      reasoning?: string
    }
  }>
  error?: { message?: string }
}

function isIntellect4Model(model: string): boolean {
  const id = model.trim().toLowerCase()
  return id === INTELLECT_4_OPENROUTER_MODEL || id === INTELLECT_4_PAID_OPENROUTER_MODEL
}

function splitProposeEdit(raw: string): Reply {
  const text = raw ?? ''
  const fence = /```propose_edit\s*\n([\s\S]*?)```/i
  const match = text.match(fence)
  if (!match) return { text: text.trim() }
  const newContent = match[1].replace(/^\n/, '').replace(/\n$/, '')
  const cleaned = text.replace(fence, '').trim()
  return { text: cleaned, newContent }
}

function messageContentToText(
  content: string | Array<{ type?: string; text?: string }> | undefined
): string {
  if (!content) return ''
  if (typeof content === 'string') return content
  return content
    .map((part) => (typeof part?.text === 'string' ? part.text : ''))
    .join('')
}

function modelIsUnavailable(status: number, message: string): boolean {
  if (status === 404 || status === 402) return true
  return /unavailable|no endpoints|insufficient credits|requires more credits|payment required/i.test(
    message
  )
}

async function completeOpenRouter(
  apiKey: string,
  model: string,
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>
): Promise<{ status: number; ok: boolean; message: string; data: OpenRouterResponse }> {
  const res = await providerFetch({
    url: `${OPENROUTER_API_BASE}/chat/completions`,
    apiKey,
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${apiKey}`,
      'HTTP-Referer': 'https://github.com/ghosttsuhima/VOXDEV-AI',
      'X-Title': 'VOXDEV-AI'
    },
    body: JSON.stringify({
      model,
      messages,
      temperature: 0.2,
      max_tokens: 8192,
      ...(model === LFM3_OPENROUTER_MODEL || isFlintCodingModel(model)
        ? { reasoning: { enabled: true } }
        : {}),
      ...(isIntellect4Model(model) ? { reasoning: { effort: 'high' } } : {})
    })
  })
  const bodyText = await res.text()
  let data: OpenRouterResponse
  try {
    data = JSON.parse(bodyText) as OpenRouterResponse
  } catch {
    throw new Error(`OpenRouter bad response ${res.status}: ${bodyText.slice(0, 400)}`)
  }
  return {
    status: res.status,
    ok: res.ok,
    message: data.error?.message || bodyText.slice(0, 400),
    data
  }
}

/** Non-streaming text chat via OpenRouter Chat Completions (OpenAI-compatible). */
export async function askOpenRouter(
  messages: Msg[],
  apiKey: string,
  model: string = DEFAULT_OPENROUTER_MODEL
): Promise<Reply> {
  const chosen = normalizeOpenRouterModel(model)
  if (
    chosen === RAVEN_1_OPENROUTER_MODEL ||
    chosen === TOOLCALL_FAST_OPENROUTER_MODEL ||
    chosen === TOOLCALL_OPENROUTER_MODEL ||
    chosen === LINGDT_OPENROUTER_MODEL
  ) {
    throw new Error(`${chosen} is not a chat model.`)
  }
  const chatMessages = [
    { role: 'system' as const, content: getVoxdevSystem() },
    ...messages
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content }))
  ]

  let used = chosen
  let result = await completeOpenRouter(apiKey, used, chatMessages)
  if (
    !result.ok &&
    used === INTELLECT_4_OPENROUTER_MODEL &&
    result.status !== 401 &&
    result.status !== 403 &&
    modelIsUnavailable(result.status, result.message)
  ) {
    used = INTELLECT_4_PAID_OPENROUTER_MODEL
    result = await completeOpenRouter(apiKey, used, chatMessages)
  }
  if (
    !result.ok &&
    used !== DEFAULT_OPENROUTER_MODEL &&
    result.status !== 401 &&
    result.status !== 403 &&
    modelIsUnavailable(result.status, result.message)
  ) {
    used = DEFAULT_OPENROUTER_MODEL
    result = await completeOpenRouter(apiKey, used, chatMessages)
  }

  if (!result.ok) {
    if (result.status === 401 || result.status === 403) {
      throw new Error(
        `OpenRouter auth failed (${result.status}). Paste a valid key from https://openrouter.ai/settings/keys in the home chat key form.\n${result.message}`
      )
    }
    throw new Error(`OpenRouter error ${result.status}: ${result.message}`)
  }

  const message = result.data.choices?.[0]?.message
  const content = messageContentToText(message?.content).trim()
  const reasoning = typeof message?.reasoning === 'string' ? message.reasoning.trim() : ''
  const text = content || reasoning
  if (!text) throw new Error('OpenRouter returned an empty reply.')
  return splitProposeEdit(text)
}
