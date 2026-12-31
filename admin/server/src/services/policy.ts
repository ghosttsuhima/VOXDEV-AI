import type { AiModel, AiProvider, FeatureType, PlanTier, User } from '@prisma/client'
import { prisma } from '../lib/prisma'
import { getQuotaSnapshot, type QuotaSnapshot } from './quota'
import { estimateCostUsd, evaluateCircuitBreaker } from './spend'
import { getPlanConfig, getSystemSetting, getVoiceConfig, parseFeatureFlags } from './settings'

export function planAllowsModel(tier: PlanTier, model: Pick<AiModel, 'minPlan'>): boolean {
  return model.minPlan === 'FREE' || tier === 'PRO' || tier === 'TEAM'
}

export type DenyCode =
  | 'CIRCUIT_BREAKER'
  | 'FEATURE_DISABLED'
  | 'QUOTA_CHAT'
  | 'QUOTA_PRO_MODEL'
  | 'QUOTA_VOICE'
  | 'MODEL_NOT_ALLOWED'
  | 'PLAN_REQUIRED'

export type PreflightInput = {
  featureType: FeatureType
  modelSlug?: string
  autoMode?: boolean
  /** Providers the IDE currently holds keys for — fallbacks skip anything else. */
  providers?: AiProvider[]
  contextChars?: number
}

export type PreflightResult =
  | {
      allowed: true
      featureType: FeatureType
      model: { slug: string; provider: AiProvider | null; displayName: string; isPro: boolean } | null
      fallbackApplied: boolean
      requestedModelSlug: string | null
      maxContextChars: number
      maxRecordSeconds: number | null
      quota: QuotaSnapshot
    }
  | { allowed: false; code: DenyCode; reason: string; quota: QuotaSnapshot | null }

type Candidate = { ok: true; model: AiModel } | { ok: false; code: DenyCode; reason: string }

function checkModel(
  model: AiModel,
  tier: PlanTier,
  providers: Set<AiProvider> | null,
  proRemaining: number
): Candidate {
  if (!model.isEnabled) {
    return { ok: false, code: 'MODEL_NOT_ALLOWED', reason: `${model.displayName} is currently disabled` }
  }
  if (!planAllowsModel(tier, model)) {
    return { ok: false, code: 'PLAN_REQUIRED', reason: `${model.displayName} requires the PRO plan` }
  }
  if (providers && !providers.has(model.provider)) {
    return {
      ok: false,
      code: 'MODEL_NOT_ALLOWED',
      reason: `${model.displayName} needs a ${model.provider} key in the IDE`
    }
  }
  if (model.minPlan === 'PRO' && proRemaining <= 0) {
    return { ok: false, code: 'QUOTA_PRO_MODEL', reason: 'Daily PRO-model limit reached' }
  }
  return { ok: true, model }
}

/** Follows fallbackSlug links (cycle-safe) until a usable model is found. */
function walkFallbackChain(
  start: AiModel,
  bySlug: Map<string, AiModel>,
  tier: PlanTier,
  providers: Set<AiProvider> | null,
  proRemaining: number
): Candidate {
  const visited = new Set<string>()
  let current: AiModel | undefined = start
  let firstFailure: Candidate | null = null
  while (current && !visited.has(current.slug)) {
    visited.add(current.slug)
    const result = checkModel(current, tier, providers, proRemaining)
    if (result.ok) return result
    firstFailure ??= result
    current = current.fallbackSlug ? bySlug.get(current.fallbackSlug) : undefined
  }
  return firstFailure ?? { ok: false, code: 'MODEL_NOT_ALLOWED', reason: 'No usable model' }
}

async function logDenied(
  userId: string,
  featureType: FeatureType,
  modelSlug: string | null,
  reason: string
): Promise<void> {
  await prisma.usageLog
    .create({
      data: { userId, featureType, modelSlug, status: 'RATE_LIMITED', errorMessage: reason }
    })
    .catch(() => undefined)
}

export async function preflight(user: User, input: PreflightInput): Promise<PreflightResult> {
  const plan = await getPlanConfig(user.planTier)
  const [system, quota] = await Promise.all([getSystemSetting(), getQuotaSnapshot(user, plan)])
  const flags = parseFeatureFlags(system.featureFlags)
  const requested = input.modelSlug?.trim() || null

  const deny = async (code: DenyCode, reason: string): Promise<PreflightResult> => {
    await logDenied(user.id, input.featureType, requested, reason)
    return { allowed: false, code, reason, quota }
  }

  if (await evaluateCircuitBreaker()) {
    return deny(
      'CIRCUIT_BREAKER',
      'VOXDEV AI is temporarily paused: the daily spend cap was reached. Please try again later.'
    )
  }

  const isVoice = input.featureType === 'VOICE_STT' || input.featureType === 'VOICE_TTS'

  if (isVoice) {
    if (flags.voiceAssistant === false) return deny('FEATURE_DISABLED', 'Voice is disabled by the admin')
    if (quota.voiceSeconds.remaining <= 0) {
      return deny('QUOTA_VOICE', `Daily voice limit reached (${quota.voiceSeconds.limit}s). Resets at ${quota.resetsAt}.`)
    }
    const voice = await getVoiceConfig()
    return {
      allowed: true,
      featureType: input.featureType,
      model: null,
      fallbackApplied: false,
      requestedModelSlug: null,
      maxContextChars: plan.maxContextChars,
      maxRecordSeconds: Math.max(1, Math.min(voice.maxRecordSeconds, Math.floor(quota.voiceSeconds.remaining))),
      quota
    }
  }

  if (input.featureType === 'WEB_SEARCH') {
    if (!plan.webSearchEnabled || flags.webSearch === false) {
      return deny('FEATURE_DISABLED', `Web search is not available on the ${plan.tier} plan`)
    }
  }
  if (input.featureType === 'AGENT_EDIT' && flags.agentEdits === false) {
    return deny('FEATURE_DISABLED', 'Agent file edits are disabled by the admin')
  }

  if (quota.chat.remaining <= 0) {
    return deny('QUOTA_CHAT', `Daily chat limit reached (${quota.chat.limit}). Resets at ${quota.resetsAt}.`)
  }

  const models = await prisma.aiModel.findMany({ orderBy: { priorityOrder: 'asc' } })
  const bySlug = new Map(models.map((m) => [m.slug, m]))
  const providers = input.providers?.length ? new Set(input.providers) : null

  let chosen: Candidate
  if (input.autoMode || !requested) {
    const candidates = models.filter((m) => m.isAutoModeCandidate)
    chosen = { ok: false, code: 'MODEL_NOT_ALLOWED', reason: 'No Auto-mode model is available for your plan and keys' }
    for (const candidate of candidates) {
      const result = walkFallbackChain(candidate, bySlug, user.planTier, providers, quota.proModel.remaining)
      if (result.ok) {
        chosen = result
        break
      }
    }
  } else {
    const model = bySlug.get(requested)
    if (!model) {
      if (flags.allowUnregisteredModels === false) {
        return deny('MODEL_NOT_ALLOWED', `Model ${requested} is not approved by the admin`)
      }
      return {
        allowed: true,
        featureType: input.featureType,
        model: { slug: requested, provider: null, displayName: requested, isPro: false },
        fallbackApplied: false,
        requestedModelSlug: requested,
        maxContextChars: plan.maxContextChars,
        maxRecordSeconds: null,
        quota
      }
    }
    chosen = walkFallbackChain(model, bySlug, user.planTier, providers, quota.proModel.remaining)
  }

  if (!chosen.ok) return deny(chosen.code, chosen.reason)

  return {
    allowed: true,
    featureType: input.featureType,
    model: {
      slug: chosen.model.slug,
      provider: chosen.model.provider,
      displayName: chosen.model.displayName,
      isPro: chosen.model.minPlan === 'PRO'
    },
    fallbackApplied: Boolean(requested && chosen.model.slug !== requested),
    requestedModelSlug: requested,
    maxContextChars: plan.maxContextChars,
    maxRecordSeconds: null,
    quota
  }
}

export type ReportInput = {
  featureType: FeatureType
  modelSlug?: string
  tokensIn: number
  tokensOut: number
  audioSeconds: number
  latencyMs?: number
  status: 'SUCCESS' | 'ERROR'
  errorMessage?: string
}

export async function reportUsage(user: User, input: ReportInput): Promise<{ id: string; estimatedCostUsd: number }> {
  const [model, voice] = await Promise.all([
    input.modelSlug ? prisma.aiModel.findUnique({ where: { slug: input.modelSlug } }) : null,
    getVoiceConfig()
  ])
  const estimatedCostUsd =
    input.status === 'SUCCESS'
      ? estimateCostUsd({
          featureType: input.featureType,
          model,
          tokensIn: input.tokensIn,
          tokensOut: input.tokensOut,
          audioSeconds: input.audioSeconds,
          voice
        })
      : 0

  const log = await prisma.usageLog.create({
    data: {
      userId: user.id,
      featureType: input.featureType,
      modelSlug: input.modelSlug ?? null,
      isProModel: model?.minPlan === 'PRO',
      tokensIn: input.tokensIn,
      tokensOut: input.tokensOut,
      audioSeconds: input.audioSeconds,
      estimatedCostUsd,
      latencyMs: input.latencyMs ?? null,
      status: input.status,
      errorMessage: input.errorMessage?.slice(0, 1000) ?? null
    }
  })
  if (estimatedCostUsd > 0) void evaluateCircuitBreaker(true).catch(() => undefined)
  return { id: log.id, estimatedCostUsd }
}
