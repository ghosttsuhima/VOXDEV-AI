import type { AiProvider } from './askAI'
import { DEFAULT_GEMINI_MODEL, DEFAULT_GROQ_MODEL, DEFAULT_OPENROUTER_MODEL } from './askAI'

export type SavedAgentModel = {
  id: string
  name: string
  provider: AiProvider
  model?: string
}

type Pin = {
  match: RegExp
  provider: AiProvider
  model: string
  fallback?: string
  note?: string
}

/**
 * Verified 19 Dec 2026 against live Groq, Gemini, and OpenRouter APIs.
 * Free variants that 429 stay listed as fallbacks only.
 */
const PINS: Pin[] = [
  { match: /^keepgroq$|^groq$/i, provider: 'groq', model: DEFAULT_GROQ_MODEL },
  { match: /^google$|^gemini/i, provider: 'google', model: DEFAULT_GEMINI_MODEL },
  {
    match: /^meta$/i,
    provider: 'openrouter',
    model: 'meta/muse-ember-1.1',
    fallback: 'meta/muse-ember'
  },
  {
    match: /^anthropic$/i,
    provider: 'openrouter',
    model: 'anthropic/claude-haiku-4.5',
    fallback: 'anthropic/claude-sonnet-4.5'
  },
  {
    match: /nemotron 3\.5 embed/i,
    provider: 'openrouter',
    model: 'nvidia/nemotron-3.5-lightning:free',
    fallback: DEFAULT_OPENROUTER_MODEL,
    note: 'No chat slug exists for Nemotron 3.5 Embed; using Lightning free.'
  },
  {
    match: /nemotron 3\.5 lightning/i,
    provider: 'openrouter',
    model: 'nvidia/nemotron-3.5-lightning:free',
    fallback: 'nvidia/nemotron-3.5-lightning'
  },
  {
    match: /decider|perplexity/i,
    provider: 'openrouter',
    model: 'perplexity/sonar',
    fallback: 'perplexity/sonar-pro',
    note: 'Decider Flash Latest is not a live OpenRouter id; using Sonar.'
  },
  {
    match: /nemotron 3\.5 super/i,
    provider: 'openrouter',
    model: 'nvidia/nemotron-3.5-super-vl:free',
    fallback: 'nvidia/nemotron-3.5-super-vl'
  },
  {
    match: /nemotron 3 ultra/i,
    provider: 'openrouter',
    model: 'nvidia/nemotron-3-ultra-550b-a55b:free',
    fallback: 'nvidia/nemotron-3-ultra-550b-a55b'
  },
  {
    match: /nemotron 3 nano/i,
    provider: 'openrouter',
    model: 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
    fallback: DEFAULT_OPENROUTER_MODEL
  },
  {
    match: /gemma 4/i,
    provider: 'openrouter',
    model: 'google/gemma-4-31b-it',
    fallback: DEFAULT_OPENROUTER_MODEL,
    note: 'google/gemma-4-31b-it:free returned 429; pinned the paid Gemma 4 31B slug.'
  },
  {
    match: /glm 5\.3/i,
    provider: 'openrouter',
    model: 'z-ai/glm-5.3',
    fallback: 'z-ai/glm-5.3-flash',
    note: 'z-ai/glm-5.3:free returned 429; pinned paid GLM 5.3.'
  },
  {
    match: /fish audio/i,
    provider: 'openrouter',
    model: DEFAULT_OPENROUTER_MODEL,
    fallback: DEFAULT_OPENROUTER_MODEL,
    note: 'Fish Audio S3 Pro is text-to-speech only; chat falls back to openrouter/free.'
  }
]

export function pinForAgentName(
  name: string,
  provider: AiProvider
): { model: string; fallback: string; note?: string } {
  const trimmed = name.trim()
  for (const pin of PINS) {
    if (pin.provider !== provider) continue
    if (!pin.match.test(trimmed)) continue
    return { model: pin.model, fallback: pin.fallback || pin.model, note: pin.note }
  }
  if (provider === 'google') {
    return { model: DEFAULT_GEMINI_MODEL, fallback: DEFAULT_GEMINI_MODEL }
  }
  if (provider === 'openrouter') {
    return { model: DEFAULT_OPENROUTER_MODEL, fallback: DEFAULT_OPENROUTER_MODEL }
  }
  return { model: DEFAULT_GROQ_MODEL, fallback: DEFAULT_GROQ_MODEL }
}

export function pinSavedAgent<T extends SavedAgentModel>(agent: T): T & { model: string } {
  const pinned = pinForAgentName(agent.name, agent.provider)
  return { ...agent, model: pinned.model }
}

export function pinSavedAgents<T extends SavedAgentModel>(agents: T[]): Array<T & { model: string }> {
  return agents.map((agent) => pinSavedAgent(agent))
}

export function fallbackModelForAgent(agent: SavedAgentModel): string {
  return pinForAgentName(agent.name, agent.provider).fallback
}

export function pinNotes(): string[] {
  return PINS.map((pin) => pin.note).filter((note): note is string => Boolean(note))
}
