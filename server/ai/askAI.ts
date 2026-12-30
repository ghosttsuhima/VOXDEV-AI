import { assertKeyMatchesProvider } from '../ai-settings/keyFingerprint'
import { DEFAULT_OPENROUTER_MODEL, normalizeOpenRouterModel } from './openrouter/ask'
import { DEFAULT_NVIDIA_MODEL } from './nvidia/ask'
import { getReplyCheck } from './loadRules'
import { isSpecialistModel } from './builtinAgents'
import { runFileAgent } from './tools/agentLoop'
import { TEAM_KEY } from './teamApi'

export type Msg = { role: 'user' | 'assistant' | 'system'; content: string }
export type Reply = {
  text: string
  newContent?: string
  writeProposal?: { path: string; original: string; content: string }
}
export type AiProvider = 'groq' | 'google' | 'openrouter' | 'nvidia'

export const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-120b'
export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite'
export { DEFAULT_OPENROUTER_MODEL, normalizeOpenRouterModel }
export const DEFAULT_PROVIDER: AiProvider = 'groq'

export const GROQ_API_BASE = 'https://api.groq.com/openai/v1'
export const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta'

/** Pin the output rules onto the latest user turn. History style was overriding the system prompt. */
export function pinReplyRules(messages: Msg[]): Msg[] {
  const check = getReplyCheck()
  const next = messages.map((message) => ({ ...message }))
  for (let i = next.length - 1; i >= 0; i--) {
    if (next[i].role !== 'user') continue
    next[i] = { ...next[i], content: `${next[i].content}\n\n${check}` }
    break
  }
  return next
}

function providerLabel(provider: AiProvider): string {
  if (provider === 'groq') return 'Groq'
  if (provider === 'google') return 'Google'
  if (provider === 'nvidia') return 'NVIDIA'
  return 'OpenRouter'
}

export async function askAI(
  messages: Msg[],
  options?: { provider?: AiProvider; model?: string; apiKey?: string; workspaceRoot?: string }
): Promise<Reply> {
  const provider = options?.provider ?? DEFAULT_PROVIDER
  const apiKey = options?.apiKey?.trim() || ''
  if (!apiKey) {
    throw new Error(
      `${providerLabel(provider)} API key missing. Paste it in the home chat “Add API key” form and Save (never paste keys in chat).`
    )
  }
  // Defense in depth: never send Groq/OpenRouter keys to Gemini (or reverse).
  if (apiKey !== TEAM_KEY) assertKeyMatchesProvider(provider, apiKey)

  const model = options?.model?.trim() || getDefaultModelForProvider(provider)
  if (isSpecialistModel(model)) {
    throw new Error(`${model} is not a chat model.`)
  }

  try {
    const pinned = pinReplyRules(messages)
    const workspaceRoot = options?.workspaceRoot?.trim()
    return await runFileAgent({
      provider,
      apiKey,
      model,
      messages: pinned,
      workspaceRoot: workspaceRoot || '',
      fileTools: Boolean(workspaceRoot)
    })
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
  if (provider === 'nvidia') return DEFAULT_NVIDIA_MODEL
  return DEFAULT_GROQ_MODEL
}
