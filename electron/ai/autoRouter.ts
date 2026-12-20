import type { AiProvider } from './askAI'
import { fallbackModelForAgent, pinSavedAgent, type SavedAgentModel } from './agentModels'

export type TaskKind = 'chat' | 'code' | 'long' | 'vision' | 'search'

export type AutoAgent = SavedAgentModel & {
  apiKey: string
}

export type AutoAttempt = {
  id: string
  name: string
  provider: AiProvider
  model: string
  fallbackModel: string
  apiKey: string
}

const CODE_RE =
  /\b(code|coding|implement|refactor|debug|bug|fix|function|class|typescript|javascript|python|rust|compile|stack trace|pull request|unit test|regex|sql|api endpoint|component|react|vite|project|app|scaffold)\b/i
const FILE_RE =
  /\b(read|write|delete|list|folder|file|directory|save|create folder|terminal|command|powershell|shell|run|banao|bana|banana|banado|likho|likh|karo|kardo|install)\b/i
const VISION_RE = /\b(image|screenshot|photo|picture|diagram|ocr|see this)\b/i
const SEARCH_RE = /\b(latest|news|today|who is|current|search|look up|price of)\b/i
const LONG_RE = /\b(summarize|summary|entire|whole file|long|document|transcript|chapter)\b/i

/** Fast local classifier. No custom model and no extra network hop. */
export function classifyTask(
  task: string,
  extras?: { hasFile?: boolean; fileChars?: number }
): TaskKind {
  const text = task.trim()
  if (VISION_RE.test(text)) return 'vision'
  if (CODE_RE.test(text) || FILE_RE.test(text) || extras?.hasFile) return 'code'
  if (SEARCH_RE.test(text)) return 'search'
  if (LONG_RE.test(text) || text.length > 1200 || (extras?.fileChars ?? 0) > 8000) return 'long'
  return 'chat'
}

const CHAINS: Record<TaskKind, RegExp[]> = {
  chat: [/^google$/i, /^keepgroq$/i, /lightning/i, /glm 5\.3/i, /gemma 4/i],
  code: [/^keepgroq$/i, /glm 5\.3/i, /nemotron 3 ultra/i, /^google$/i, /^anthropic$/i],
  long: [/nemotron 3 ultra/i, /glm 5\.3/i, /^google$/i, /^keepgroq$/i, /^meta$/i],
  vision: [/super vl/i, /gemma 4/i, /^google$/i, /nano/i],
  search: [/decider|perplexity/i, /^google$/i, /^keepgroq$/i, /glm 5\.3/i]
}

function capable(agent: AutoAgent): boolean {
  return Boolean(agent.apiKey)
}

function toAttempt(agent: AutoAgent): AutoAttempt {
  const pinned = pinSavedAgent(agent)
  return {
    id: pinned.id,
    name: pinned.name,
    provider: pinned.provider,
    model: pinned.model || fallbackModelForAgent(pinned),
    fallbackModel: fallbackModelForAgent(pinned),
    apiKey: agent.apiKey
  }
}

/** Prefer the classified chain, then any remaining saved agent that has a key. */
export function buildAutoChain(kind: TaskKind, agents: AutoAgent[]): AutoAttempt[] {
  const ready = agents.filter(capable).map(toAttempt)
  const used = new Set<string>()
  const chain: AutoAttempt[] = []
  for (const pattern of CHAINS[kind]) {
    const hit = ready.find((agent) => !used.has(agent.id) && pattern.test(agent.name))
    if (!hit) continue
    used.add(hit.id)
    chain.push(hit)
  }
  for (const agent of ready) {
    if (used.has(agent.id)) continue
    used.add(agent.id)
    chain.push(agent)
  }
  return chain
}

export function isLimitError(message: string): boolean {
  return /token|context[_ ]length|context_length_exceeded|context window|maximum context|max(?:imum)? tokens|rate[\s-]?limit|too many requests|\b429\b|quota|tokens per|\btpm\b|request too large|payload too large|finish_reason["\s:=]+length|finishReason["\s:=]+MAX_TOKENS/i.test(
    message
  )
}

export function autoRouteLabel(input: {
  agentName: string
  resumedFrom?: string | null
}): string {
  if (input.resumedFrom) return `Auto → resumed by ${input.agentName}`
  return `Auto → ${input.agentName}`
}

/**
 * Walk the Auto chain. On a token/rate/context limit, keep the same message
 * history and continue on the next capable agent.
 */
export async function runWithContextHandoff<T>(input: {
  messages: Array<{ role: 'user' | 'assistant' | 'system'; content: string }>
  chain: AutoAttempt[]
  run: (
    attempt: AutoAttempt,
    messages: Array<{ role: 'user' | 'assistant' | 'system'; content: string }>
  ) => Promise<T>
}): Promise<{ result: T; used: AutoAttempt; resumedFrom: AutoAttempt | null; history: typeof input.messages }> {
  if (!input.chain.length) throw new Error('No saved agent has a working API key for Auto.')
  let history = input.messages.map((message) => ({ ...message }))
  let lastError = 'Auto could not finish the task.'
  let first: AutoAttempt | null = null
  for (let index = 0; index < input.chain.length; index++) {
    const attempt = input.chain[index]
    if (!first) first = attempt
    try {
      const result = await input.run(attempt, history)
      return {
        result,
        used: attempt,
        resumedFrom: index > 0 ? first : null,
        history
      }
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error)
      const partial =
        error && typeof error === 'object' && 'partial' in error
          ? String((error as { partial?: unknown }).partial ?? '')
          : ''
      if (partial.trim()) {
        history = [...history, { role: 'assistant', content: partial.trim() }]
      }
      const canSwitch = isLimitError(lastError) && index < input.chain.length - 1
      if (!canSwitch) throw error instanceof Error ? error : new Error(lastError)
    }
  }
  throw new Error(lastError)
}
