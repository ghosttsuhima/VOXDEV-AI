import type { AiProvider } from './askAI'

export type BuiltinRole = 'chat' | 'evaluator' | 'toolcall' | 'decision'

export type BuiltinAgent = {
  name: string
  provider: AiProvider
  model: string
  role: BuiltinRole
}

/** Built-in agents that should appear in the picker. Auto and token fallback use chat roles only. */
export const BUILTIN_AGENTS: BuiltinAgent[] = [
  {
    name: 'INTELLECT-4',
    provider: 'openrouter',
    model: 'prime-intellect/intellect-4:free',
    role: 'chat'
  },
  {
    name: 'RAVEN-1',
    provider: 'openrouter',
    model: 'langchain/raven-1:free',
    role: 'evaluator'
  },
  {
    name: 'Toolcall Fast',
    provider: 'openrouter',
    model: 'scaledown/toolcall-fast:free',
    role: 'toolcall'
  },
  {
    name: 'Toolcall 2',
    provider: 'openrouter',
    model: 'scaledown/toolcall:free',
    role: 'toolcall'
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
    name: 'LingDT Decision Fast',
    provider: 'openrouter',
    model: 'antdigital/lingdt-decision-fast-1.0:free',
    role: 'decision'
  },
  {
    name: 'LFM3-1.7B',
    provider: 'openrouter',
    model: 'liquid/lfm-3-1.7b:free',
    role: 'chat'
  }
]

export const INTELLECT_4_MODEL = 'prime-intellect/intellect-4:free'
export const RAVEN_1_MODEL = 'langchain/raven-1:free'
export const TOOLCALL_FAST_MODEL = 'scaledown/toolcall-fast:free'
export const TOOLCALL_MODEL = 'scaledown/toolcall:free'
export const FLINT_LATEST_MODEL = '~recursive/flint-latest:free'
export const FLINT_11_MODEL = 'recursive/flint-v1.1:free'
export const LINGDT_MODEL = 'antdigital/lingdt-decision-fast-1.0:free'
export const LFM3_MODEL = 'liquid/lfm-3-1.7b:free'

export function isLfm3Model(model?: string): boolean {
  return (model?.trim().toLowerCase() || '') === LFM3_MODEL
}

export function isFlintCodingModel(model?: string): boolean {
  const id = model?.trim().toLowerCase() || ''
  return id === FLINT_11_MODEL || id === FLINT_LATEST_MODEL
}

export function builtinAgentForName(name: string): BuiltinAgent | null {
  const needle = name.trim().toLowerCase()
  if (!needle) return null
  return BUILTIN_AGENTS.find((agent) => agent.name.toLowerCase() === needle) ?? null
}

export function builtinAgentForModel(model: string): BuiltinAgent | null {
  const needle = model.trim().toLowerCase()
  if (!needle) return null
  return BUILTIN_AGENTS.find((agent) => agent.model.toLowerCase() === needle) ?? null
}

export function agentRoleForModel(model?: string): BuiltinRole {
  const builtin = model ? builtinAgentForModel(model) : null
  return builtin?.role ?? 'chat'
}

export function isChatCapableModel(model?: string): boolean {
  return agentRoleForModel(model) === 'chat'
}

export function isRavenModel(model?: string): boolean {
  return agentRoleForModel(model) === 'evaluator'
}

export function isToolcallModel(model?: string): boolean {
  return agentRoleForModel(model) === 'toolcall'
}

export function isDecisionModel(model?: string): boolean {
  return agentRoleForModel(model) === 'decision'
}

export function isSpecialistModel(model?: string): boolean {
  const role = agentRoleForModel(model)
  return role === 'evaluator' || role === 'toolcall' || role === 'decision'
}
