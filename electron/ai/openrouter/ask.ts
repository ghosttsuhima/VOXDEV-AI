import type { Msg, Reply } from '../askAI'
import { VOXDEV_SYSTEM } from '../rules'

export const OPENROUTER_API_BASE = 'https://openrouter.ai/api/v1'
/** Picks a model that is free right now. Muse Ember's free slug was withdrawn. */
export const DEFAULT_OPENROUTER_MODEL = 'openrouter/free'

/** Free route was withdrawn; OpenRouter answers it with 404. */
const RETIRED_OPENROUTER_MODELS = new Set(['meta/muse-ember-1.1:free'])

export function normalizeOpenRouterModel(model: string): string {
  const id = model.trim()
  if (!id || RETIRED_OPENROUTER_MODELS.has(id)) return DEFAULT_OPENROUTER_MODEL
  return id
}

const SYSTEM = VOXDEV_SYSTEM

type OpenRouterResponse = {
  choices?: Array<{
    finish_reason?: string
    message?: { content?: string | Array<{ type?: string; text?: string }> }
  }>
  error?: { message?: string }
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
  const res = await fetch(`${OPENROUTER_API_BASE}/chat/completions`, {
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
      temperature: 0.7,
      max_tokens: 8192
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
  model: string = DEFAULT_OPENROUTER_MODEL,
  options?: { allowFreeFallback?: boolean; fallbackModel?: string }
): Promise<Reply> {
  const chosen = normalizeOpenRouterModel(model)
  const chatMessages = [
    { role: 'system' as const, content: SYSTEM },
    ...messages
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content }))
  ]

  let used = chosen
  let result = await completeOpenRouter(apiKey, used, chatMessages)
  const fallback = options?.fallbackModel?.trim()
  if (
    !result.ok &&
    fallback &&
    fallback !== used &&
    result.status !== 401 &&
    result.status !== 403 &&
    modelIsUnavailable(result.status, result.message)
  ) {
    used = fallback
    result = await completeOpenRouter(apiKey, used, chatMessages)
  }
  const allowFree = options?.allowFreeFallback !== false
  if (
    !result.ok &&
    allowFree &&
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

  const content = messageContentToText(result.data.choices?.[0]?.message?.content).trim()
  const finish = String(result.data.choices?.[0]?.finish_reason || '').toLowerCase()
  if (finish === 'length') {
    const error = new Error('finish_reason length') as Error & { partial?: string }
    error.partial = content
    throw error
  }
  if (!content) throw new Error('OpenRouter returned an empty reply.')
  return splitProposeEdit(content)
}
