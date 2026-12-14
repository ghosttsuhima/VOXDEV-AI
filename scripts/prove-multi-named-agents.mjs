/**
 * Prove: sequential Save of Meta + Anthropic (same OpenRouter provider) + Groq + Google
 * never removes siblings. Cap 50. Matches electron/ai-settings/agents.ts upsert rules.
 */
const MAX_SAVED_AGENTS = 50

function sanitizeAgentLabel(raw, fallback) {
  const s = typeof raw === 'string' ? raw.trim() : ''
  return s || fallback
}

function defaultAgentLabel(provider) {
  if (provider === 'google') return 'Google'
  if (provider === 'openrouter') return 'OpenRouter'
  return 'Groq'
}

function newAgentId() {
  return `ag_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

function upsertAgentInList(agents, input) {
  const next = [...agents]
  const name = sanitizeAgentLabel(input.name, defaultAgentLabel(input.provider))
  const needle = name.toLowerCase()
  let idx = -1
  if (input.id) idx = next.findIndex((a) => a.id === input.id)
  if (idx < 0) idx = next.findIndex((a) => a.name.toLowerCase() === needle)
  let agent
  let created = false
  if (idx >= 0) {
    agent = { ...next[idx], name, provider: input.provider }
    next[idx] = agent
  } else {
    if (next.length >= MAX_SAVED_AGENTS) {
      throw new Error(`Agent list is full (max ${MAX_SAVED_AGENTS})`)
    }
    agent = { id: newAgentId(), name, provider: input.provider }
    next.push(agent)
    created = true
  }
  return { agents: next, agent, created }
}

function names(list) {
  return list.map((a) => a.name)
}

let agents = []
const sequence = [
  { name: 'KeepGroq', provider: 'groq' },
  { name: 'Google', provider: 'google' },
  { name: 'Meta', provider: 'openrouter' },
  { name: 'Anthropic', provider: 'openrouter' }
]

const steps = []
for (const row of sequence) {
  const before = names(agents)
  const result = upsertAgentInList(agents, row)
  agents = result.agents
  steps.push({
    saved: row.name,
    provider: row.provider,
    created: result.created,
    before,
    after: names(agents)
  })
}

const finalNames = names(agents)
const openRouterCount = agents.filter((a) => a.provider === 'openrouter').length
const required = ['KeepGroq', 'Google', 'Meta', 'Anthropic']
const allVisible = required.every((n) => finalNames.includes(n))
const noOverwrite =
  openRouterCount === 2 &&
  agents.filter((a) => a.provider === 'groq').length === 1 &&
  agents.filter((a) => a.provider === 'google').length === 1

// Updating Anthropic again must not drop Meta
const again = upsertAgentInList(agents, { name: 'Anthropic', provider: 'openrouter' })
agents = again.agents
const stillAll = required.every((n) => names(agents).includes(n))

// Cap 50
let capped = [...agents]
let hitCap = false
try {
  for (let i = 0; i < 60; i++) {
    capped = upsertAgentInList(capped, {
      name: `Extra${i}`,
      provider: 'groq'
    }).agents
  }
} catch (e) {
  hitCap = /full \(max 50\)/i.test(String(e.message || e))
}
const atCap = capped.length === MAX_SAVED_AGENTS && hitCap

const ok = allVisible && noOverwrite && stillAll && atCap && agents.length === 4

const report = {
  steps,
  finalNames: names(agents),
  openRouterCount,
  allVisible,
  noOverwrite,
  stillAllAfterAnthropicResave: stillAll,
  cap50: atCap,
  ok
}

console.log(JSON.stringify(report, null, 2))
console.log(ok ? 'PROOF_OK' : 'PROOF_FAIL')
process.exit(ok ? 0 : 1)
