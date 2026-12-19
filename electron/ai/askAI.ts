import { assertKeyMatchesProvider } from '../ai-settings/keyFingerprint'
import { askOpenRouter, DEFAULT_OPENROUTER_MODEL, normalizeOpenRouterModel } from './openrouter/ask'
import { VOXDEV_SYSTEM } from './rules'

export type Msg = { role: 'user' | 'assistant' | 'system'; content: string }
export type FileAction = {
  id: string
  kind: 'write' | 'delete' | 'mkdir' | 'command'
  path: string
  originalContent: string
  proposedContent: string
  isDirectory: boolean
  diffPreview: string
}
export type Reply = { text: string; newContent?: string; fileAction?: FileAction }
export type AskOptions = {
  provider?: AiProvider
  model?: string
  apiKey?: string
  fallbackModel?: string
  allowFreeFallback?: boolean
  mockLimit?: boolean
}
export type AiProvider = 'groq' | 'google' | 'openrouter'

export const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-120b'
export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite'
export { DEFAULT_OPENROUTER_MODEL, normalizeOpenRouterModel }
export const DEFAULT_PROVIDER: AiProvider = 'groq'

export const GROQ_API_BASE = 'https://api.groq.com/openai/v1'
export const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta'

const SYSTEM = VOXDEV_SYSTEM

type GeminiPart = { text?: string }
type GeminiContent = { role: 'user' | 'model'; parts: GeminiPart[] }

type GeminiResponse = {
  candidates?: Array<{ finishReason?: string; content?: { parts?: GeminiPart[] } }>
  error?: { message?: string }
}

type GroqResponse = {
  choices?: Array<{ finish_reason?: string; message?: { content?: string } }>
  error?: { message?: string }
}

function limitError(message: string, partial = ''): Error & { partial?: string } {
  const error = new Error(message) as Error & { partial?: string }
  if (partial.trim()) error.partial = partial.trim()
  return error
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

function toGeminiContents(messages: Msg[]): GeminiContent[] {
  const out: GeminiContent[] = []
  for (const msg of messages) {
    if (msg.role !== 'user' && msg.role !== 'assistant') continue
    const role = msg.role === 'assistant' ? 'model' : 'user'
    const prev = out[out.length - 1]
    if (prev && prev.role === role) {
      prev.parts[0].text = `${prev.parts[0].text ?? ''}\n${msg.content}`
    } else {
      out.push({ role, parts: [{ text: msg.content }] })
    }
  }
  return out
}

async function askGemini(messages: Msg[], apiKey: string, model: string): Promise<Reply> {
  const contents = toGeminiContents(messages)
  if (!contents.length) throw new Error('Empty prompt')
  const url = `${GEMINI_API_BASE}/models/${encodeURIComponent(model)}:generateContent`
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM }] },
      contents,
      generationConfig: { maxOutputTokens: 8192 }
    })
  })
  const bodyText = await res.text()
  let data: GeminiResponse
  try {
    data = JSON.parse(bodyText) as GeminiResponse
  } catch {
    throw new Error(`Gemini bad response ${res.status}: ${bodyText.slice(0, 400)}`)
  }
  if (!res.ok) {
    throw new Error(`Gemini error ${res.status}: ${data.error?.message || bodyText.slice(0, 400)}`)
  }
  const content = (data.candidates?.[0]?.content?.parts ?? [])
    .map((p) => p.text ?? '')
    .join('')
    .trim()
  const finish = String(data.candidates?.[0]?.finishReason || '')
  if (/MAX_TOKENS/i.test(finish)) throw limitError('finishReason MAX_TOKENS', content)
  if (!content) throw new Error('Gemini returned an empty reply.')
  return splitProposeEdit(content)
}

async function askGroq(messages: Msg[], apiKey: string, model: string): Promise<Reply> {
  const chatMessages = [
    { role: 'system' as const, content: SYSTEM },
    ...messages
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content }))
  ]
  const res = await fetch(`${GROQ_API_BASE}/chat/completions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model,
      messages: chatMessages,
      temperature: 0.7,
      max_tokens: 8192
    })
  })
  const bodyText = await res.text()
  let data: GroqResponse
  try {
    data = JSON.parse(bodyText) as GroqResponse
  } catch {
    throw new Error(`Groq bad response ${res.status}: ${bodyText.slice(0, 400)}`)
  }
  if (!res.ok) {
    const msg = data.error?.message || bodyText.slice(0, 400)
    if (res.status === 401 || res.status === 403) {
      throw new Error(
        `Groq auth failed (${res.status}). Paste a valid key from https://console.groq.com/keys in the home chat key form.\n${msg}`
      )
    }
    throw new Error(`Groq error ${res.status}: ${msg}`)
  }
  const content = (data.choices?.[0]?.message?.content ?? '').trim()
  const finish = String(data.choices?.[0]?.finish_reason || '').toLowerCase()
  if (finish === 'length') throw limitError('finish_reason length', content)
  if (!content) throw new Error('Groq returned an empty reply.')
  return splitProposeEdit(content)
}

function providerLabel(provider: AiProvider): string {
  if (provider === 'groq') return 'Groq'
  if (provider === 'google') return 'Google'
  return 'OpenRouter'
}

export async function askAI(messages: Msg[], options?: AskOptions): Promise<Reply> {
  const provider = options?.provider ?? DEFAULT_PROVIDER
  const apiKey = options?.apiKey?.trim()
  if (!apiKey) {
    throw new Error(
      `${providerLabel(provider)} API key missing. Paste it in the home chat “Add API key” form and Save (never paste keys in chat).`
    )
  }
  // Defense in depth: never send Groq/OpenRouter keys to Gemini (or reverse).
  assertKeyMatchesProvider(provider, apiKey)

  if (options?.mockLimit) {
    throw new Error('429 rate limit mock')
  }

  const model = options?.model?.trim() || getDefaultModelForProvider(provider)

  try {
    if (provider === 'groq') return await askGroq(messages, apiKey, model)
    if (provider === 'openrouter') {
      return await askOpenRouter(messages, apiKey, model, {
        allowFreeFallback: options?.allowFreeFallback,
        fallbackModel: options?.fallbackModel
      })
    }
    return await askGemini(messages, apiKey, model)
  } catch (error) {
    if (error instanceof Error && /fetch|network|ECONN/i.test(error.message)) {
      throw new Error(`${provider} unreachable (${error.message})`)
    }
    throw error
  }
}

export function getDefaultModelForProvider(provider: AiProvider): string {
  if (provider === 'google') return DEFAULT_GEMINI_MODEL
  if (provider === 'openrouter') return DEFAULT_OPENROUTER_MODEL
  return DEFAULT_GROQ_MODEL
}
