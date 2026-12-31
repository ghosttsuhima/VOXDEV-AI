/** Built-in agents the team API can serve. Keys never leave this process. */
export const TEAM_AGENTS = [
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
  },
  {
    name: 'OpenAI Voice',
    provider: 'openai',
    model: 'gpt-4.1-mini',
    role: 'chat'
  }
]

export const PROVIDER_ENV = {
  groq: 'GROQ_API_KEY',
  google: 'GOOGLE_API_KEY',
  openrouter: 'OPENROUTER_API_KEY',
  nvidia: 'NVIDIA_API_KEY',
  openai: 'OPENAI_API_KEY'
}

export function findTeamAgent(name) {
  const needle = String(name || '')
    .trim()
    .toLowerCase()
  if (!needle) return null
  return TEAM_AGENTS.find((agent) => agent.name.toLowerCase() === needle) ?? null
}
