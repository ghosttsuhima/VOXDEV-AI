import type { AiProvider } from '../ai/askAI'

export type KeyKind = 'groq' | 'google' | 'openrouter' | 'nvidia' | 'unknown'

/** Infer provider from common API key prefixes (never log the key). */
export function detectKeyKind(raw: string): KeyKind {
  const key = raw.trim()
  if (!key) return 'unknown'
  if (/^gsk_/i.test(key)) return 'groq'
  if (/^sk-or-/i.test(key)) return 'openrouter'
  if (/^nvapi-/i.test(key)) return 'nvidia'
  if (/^AIza/i.test(key)) return 'google'
  return 'unknown'
}

export function providerDisplayName(provider: AiProvider): string {
  if (provider === 'groq') return 'Groq'
  if (provider === 'openrouter') return 'OpenRouter'
  if (provider === 'nvidia') return 'NVIDIA'
  return 'Google'
}

/**
 * Throws a clear, actionable error when a key clearly belongs to another provider.
 * Unknown shapes are allowed (some Google keys are not AIza-prefixed).
 */
export function assertKeyMatchesProvider(provider: AiProvider, apiKey: string): void {
  const kind = detectKeyKind(apiKey)
  if (kind === 'unknown' || kind === provider) return

  const want = providerDisplayName(provider)
  const got = providerDisplayName(kind)
  throw new Error(
    `This API key looks like a ${got} key, not ${want}. ` +
      `Open Add API key → ${got} tab, paste the key there, and Save. ` +
      `Never send a Groq/OpenRouter key to Google Gemini (or the reverse).`
  )
}

/**
 * If the stored key's prefix disagrees with the chosen provider, return the
 * provider the key actually belongs to so we never hit the wrong API.
 */
export function coerceProviderForKey(
  provider: AiProvider,
  apiKey: string
): { provider: AiProvider; rebound: boolean; from?: AiProvider } {
  const kind = detectKeyKind(apiKey)
  if (kind === 'unknown' || kind === provider) {
    return { provider, rebound: false }
  }
  return { provider: kind, rebound: true, from: provider }
}
