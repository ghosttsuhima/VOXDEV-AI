export type PickerAgentRow = {
  id: string
  name: string
  provider: string
  model?: string
}

export type TeamPickerAgent = {
  name: string
  provider: string
  model: string
  role?: string
}

const SPECIALIST_MODELS = new Set([
  'langchain/raven-1:free',
  'scaledown/toolcall-fast:free',
  'scaledown/toolcall:free',
  'antdigital/lingdt-decision-fast-1.0:free'
])

const FALLBACK_CHAT_AGENTS: TeamPickerAgent[] = [
  {
    name: 'INTELLECT-4',
    provider: 'openrouter',
    model: 'prime-intellect/intellect-4:free',
    role: 'chat'
  },
  {
    name: 'Flint Latest',
    provider: 'openrouter',
    model: '~recursive/flint-latest:free',
    role: 'chat'
  },
  {
    name: 'Flint 1.1',
    provider: 'openrouter',
    model: 'recursive/flint-v1.1:free',
    role: 'chat'
  },
  {
    name: 'LFM3-1.7B',
    provider: 'openrouter',
    model: 'liquid/lfm-3-1.7b:free',
    role: 'chat'
  },
  {
    name: 'GLM-5.3-Flash',
    provider: 'nvidia',
    model: 'z-ai/glm-5.3-flash',
    role: 'chat'
  },
  {
    name: 'GPT-OSS 120B',
    provider: 'groq',
    model: 'openai/gpt-oss-120b',
    role: 'chat'
  },
  {
    name: 'Gemini 3.5 Flash-Lite',
    provider: 'google',
    model: 'gemini-3.5-flash-lite',
    role: 'chat'
  }
]

function norm(value?: string): string {
  return (value || '').trim().toLowerCase()
}

export function isUsableChatAgent(agent: { name?: string; model?: string }): boolean {
  const model = norm(agent.model)
  if (!model) return true
  if (SPECIALIST_MODELS.has(model)) return false
  if (model.includes('embed')) return false
  return true
}

function matchesTeamChat(agent: PickerAgentRow, teamChat: TeamPickerAgent[]): boolean {
  const name = norm(agent.name)
  const model = norm(agent.model)
  return teamChat.some((team) => norm(team.name) === name || (model && norm(team.model) === model))
}

/** Model picker: only chat agents whose provider is ready, and only Render team chat models when the team API is live. */
export function filterPickerAgents<T extends PickerAgentRow>(
  agents: T[],
  opts: {
    hasKeyFor: (provider: string) => boolean
    teamApi?: boolean
    teamAgents?: TeamPickerAgent[] | null
  }
): T[] {
  const teamChat = (opts.teamAgents ?? [])
    .filter((agent) => (agent.role || 'chat') === 'chat')
    .filter((agent) => opts.hasKeyFor(agent.provider))
  const catalog = teamChat.length > 0 ? teamChat : FALLBACK_CHAT_AGENTS
  const useCatalog = Boolean(opts.teamApi) || teamChat.length > 0

  return agents.filter((agent) => {
    if (!opts.hasKeyFor(agent.provider)) return false
    if (!isUsableChatAgent(agent)) return false
    if (!useCatalog) return true
    return matchesTeamChat(agent, catalog)
  })
}
