import type { PlanConfig, PlanTier, Prisma, SystemSetting, VoiceConfig } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '../lib/prisma'
import {
  DEFAULT_FEATURE_FLAGS,
  DEFAULT_PLANS,
  DEFAULT_SYSTEM_SETTING,
  DEFAULT_VOICE_CONFIG,
  SINGLETON_ID,
  type FeatureFlags,
  type LanguageEntry
} from '../domain/defaults'

export const LanguageEntrySchema = z.object({
  code: z
    .string()
    .trim()
    .min(2)
    .max(12)
    .regex(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/, 'Use an ISO language code like en, hi, bgc or en-IN'),
  name: z.string().trim().min(1).max(60),
  defaultVoiceId: z.string().trim().min(1).max(80),
  enabled: z.boolean()
})

export const FeatureFlagsSchema = z.record(
  z.string().trim().min(1).max(64).regex(/^[A-Za-z][A-Za-z0-9_.-]*$/, 'Invalid flag key'),
  z.union([z.boolean(), z.number(), z.string().max(500)])
)

export function parseLanguages(raw: Prisma.JsonValue): LanguageEntry[] {
  const parsed = z.array(LanguageEntrySchema).safeParse(raw)
  return parsed.success ? parsed.data : []
}

export function parseFeatureFlags(raw: Prisma.JsonValue): FeatureFlags {
  const parsed = FeatureFlagsSchema.safeParse(raw)
  return { ...DEFAULT_FEATURE_FLAGS, ...(parsed.success ? parsed.data : {}) }
}

export async function getSystemSetting(): Promise<SystemSetting> {
  return prisma.systemSetting.upsert({
    where: { id: SINGLETON_ID },
    create: { id: SINGLETON_ID, ...DEFAULT_SYSTEM_SETTING },
    update: {}
  })
}

export async function getVoiceConfig(): Promise<VoiceConfig> {
  return prisma.voiceConfig.upsert({
    where: { id: SINGLETON_ID },
    create: { id: SINGLETON_ID, ...DEFAULT_VOICE_CONFIG },
    update: {}
  })
}

export async function getPlanConfig(tier: PlanTier): Promise<PlanConfig> {
  const existing = await prisma.planConfig.findUnique({ where: { tier } })
  if (existing) return existing
  const fallback = DEFAULT_PLANS.find((p) => p.tier === tier) ?? DEFAULT_PLANS[0]
  return prisma.planConfig.upsert({
    where: { tier },
    create: { ...fallback, tier },
    update: {}
  })
}

export function serializeVoiceConfig(voice: VoiceConfig): Omit<VoiceConfig, 'enabledLanguages'> & {
  enabledLanguages: LanguageEntry[]
} {
  return { ...voice, enabledLanguages: parseLanguages(voice.enabledLanguages) }
}

export function serializeSystemSetting(setting: SystemSetting): Omit<SystemSetting, 'featureFlags'> & {
  featureFlags: FeatureFlags
} {
  return { ...setting, featureFlags: parseFeatureFlags(setting.featureFlags) }
}
