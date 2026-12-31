import { z } from 'zod'

export const PlanTierSchema = z.enum(['FREE', 'PRO', 'TEAM'])
export const UserStatusSchema = z.enum(['ACTIVE', 'SUSPENDED'])
export const UserRoleSchema = z.enum(['USER', 'SUPER_ADMIN'])
export const ProviderSchema = z.enum(['GROQ', 'GEMINI', 'OPENROUTER', 'OLLAMA_CLOUD'])
export const ModelAccessTierSchema = z.enum(['FREE', 'PRO'])
export const FeatureTypeSchema = z.enum(['CHAT', 'AGENT_EDIT', 'VOICE_STT', 'VOICE_TTS', 'WEB_SEARCH'])
export const UsageStatusSchema = z.enum(['SUCCESS', 'RATE_LIMITED', 'ERROR'])

export const IdParamsSchema = z.object({ id: z.string().trim().min(1).max(64) })

export const PaginationSchema = z.object({
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25)
})

export function pageMeta(page: number, pageSize: number, total: number) {
  return { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) }
}

/** Shallow before/after diff of the keys that were actually submitted. */
export function diffFields<T extends Record<string, unknown>>(
  before: T,
  patch: Partial<T>
): Record<string, { from: unknown; to: unknown }> {
  const out: Record<string, { from: unknown; to: unknown }> = {}
  for (const key of Object.keys(patch) as Array<keyof T>) {
    const from = before[key]
    const to = patch[key]
    if (JSON.stringify(from) !== JSON.stringify(to)) {
      out[String(key)] = { from: from ?? null, to: to ?? null }
    }
  }
  return out
}
