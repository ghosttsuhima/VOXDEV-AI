/** Hardcoded wake phrase. Command mic stays off until English "voxdev" is clearly heard. */
export const WAKE_PHRASES = ['voxdev'] as const

export function normalizeWakePhrase(phrase: string): string {
  return phrase.toLowerCase().replace(/[^a-z]+/g, ' ').trim()
}

export function isWakeKeyword(phrase: string): boolean {
  const normalized = normalizeWakePhrase(phrase)
  if (!normalized || normalized.includes('hey')) return false
  return normalized === 'voxdev' || normalized === 'vox dev'
}

export const WAKE_PROMPT = 'Pehle clearly English mein "voxdev" bolo. Uske baad hi voice command sununga.'
