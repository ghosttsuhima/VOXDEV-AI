import type { AiProvider } from '../ai/askAI'

export function defaultAgentLabel(provider: AiProvider): string {
  if (provider === 'google') return 'Google'
  if (provider === 'openrouter') return 'OpenRouter'
  if (provider === 'nvidia') return 'NVIDIA'
  return 'Groq'
}

export function sanitizeAgentLabel(raw: unknown, fallback: string): string {
  const value = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : ''
  if (!value) return fallback
  return value.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 40) || fallback
}
