import type { AiProvider } from '../ai/askAI'
import { defaultAgentLabel, sanitizeAgentLabel } from './agentLabels'

export const MAX_SAVED_AGENTS = 50

export type SavedAgent = {
  id: string
  name: string
  provider: AiProvider
  /** Optional provider model id. Built-in agents pin a specific model. */
  model?: string
}

export function newAgentId(): string {
  return `ag_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

export function normalizeSavedAgents(raw: unknown): SavedAgent[] {
  if (!Array.isArray(raw)) return []
  const out: SavedAgent[] = []
  const seenIds = new Set<string>()
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const row = item as Record<string, unknown>
    const provider =
      row.provider === 'google' ||
      row.provider === 'openrouter' ||
      row.provider === 'groq' ||
      row.provider === 'nvidia'
        ? (row.provider as AiProvider)
        : null
    if (!provider) continue
    const name = sanitizeAgentLabel(row.name, defaultAgentLabel(provider))
    let id = typeof row.id === 'string' && row.id.trim() ? row.id.trim() : newAgentId()
    if (seenIds.has(id)) id = newAgentId()
    seenIds.add(id)
    const model = typeof row.model === 'string' && row.model.trim() ? row.model.trim() : undefined
    out.push(model ? { id, name, provider, model } : { id, name, provider })
    if (out.length >= MAX_SAVED_AGENTS) break
  }
  return out
}

/**
 * Upsert one named agent. Never removes other agents.
 * - If `id` matches → update that row's name/provider
 * - Else if same name (case-insensitive) exists → update that row
 * - Else append (unless at cap 50)
 */
export function upsertAgentInList(
  agents: SavedAgent[],
  input: { name: string; provider: AiProvider; id?: string; model?: string }
): { agents: SavedAgent[]; agent: SavedAgent; created: boolean } {
  const next = [...agents]
  const name = sanitizeAgentLabel(input.name, defaultAgentLabel(input.provider))
  const needle = name.toLowerCase()
  const model = typeof input.model === 'string' && input.model.trim() ? input.model.trim() : undefined

  let idx = -1
  if (input.id) idx = next.findIndex((a) => a.id === input.id)
  if (idx < 0) idx = next.findIndex((a) => a.name.toLowerCase() === needle)

  let agent: SavedAgent
  let created = false
  if (idx >= 0) {
    const keptModel = model || next[idx].model
    agent = keptModel
      ? { ...next[idx], name, provider: input.provider, model: keptModel }
      : { ...next[idx], name, provider: input.provider }
    next[idx] = agent
  } else {
    if (next.length >= MAX_SAVED_AGENTS) {
      throw new Error(
        `Agent list is full (max ${MAX_SAVED_AGENTS}). Delete an agent before adding another.`
      )
    }
    agent = model
      ? { id: newAgentId(), name, provider: input.provider, model }
      : { id: newAgentId(), name, provider: input.provider }
    next.push(agent)
    created = true
  }
  return { agents: next, agent, created }
}

export function removeAgentFromList(agents: SavedAgent[], id: string): SavedAgent[] {
  return agents.filter((a) => a.id !== id)
}

export function findAgentByName(agents: SavedAgent[], name: string): SavedAgent | null {
  const needle = name.trim().toLowerCase()
  if (!needle) return null
  return agents.find((a) => a.name.toLowerCase() === needle) ?? null
}

export function findAgentById(agents: SavedAgent[], id: string): SavedAgent | null {
  return agents.find((a) => a.id === id) ?? null
}

/** Derive legacy per-provider labels (latest name per provider) for older UI paths. */
export function deriveAgentLabels(agents: SavedAgent[]): Partial<Record<AiProvider, string>> {
  const out: Partial<Record<AiProvider, string>> = {}
  for (const agent of agents) {
    out[agent.provider] = agent.name
  }
  return out
}
