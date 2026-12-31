import { Router } from 'express'
import { prisma } from '../lib/prisma'
import { publicUser } from '../lib/serialize'
import { currentUser, requireAuth } from '../middleware/auth'
import { planAllowsModel } from '../services/policy'
import { getQuotaSnapshot } from '../services/quota'
import {
  getPlanConfig,
  getSystemSetting,
  getVoiceConfig,
  parseFeatureFlags,
  parseLanguages
} from '../services/settings'

export const configRouter = Router()

/** Runtime config pulled by the IDE on sign-in and periodically afterwards. */
configRouter.get('/runtime', requireAuth, async (req, res) => {
  const user = currentUser(req)
  const plan = await getPlanConfig(user.planTier)
  const [models, voice, system, quota] = await Promise.all([
    prisma.aiModel.findMany({ where: { isEnabled: true }, orderBy: { priorityOrder: 'asc' } }),
    getVoiceConfig(),
    getSystemSetting(),
    getQuotaSnapshot(user, plan)
  ])

  const visibleModels = models.map((m) => ({
    slug: m.slug,
    displayName: m.displayName,
    provider: m.provider,
    minPlan: m.minPlan,
    isAutoModeCandidate: m.isAutoModeCandidate,
    priorityOrder: m.priorityOrder,
    fallbackSlug: m.fallbackSlug,
    accessible: planAllowsModel(user.planTier, m)
  }))

  res.setHeader('Cache-Control', 'no-store')
  res.json({
    user: publicUser(user),
    plan: {
      tier: plan.tier,
      dailyChatLimit: plan.dailyChatLimit,
      dailyProModelLimit: plan.dailyProModelLimit,
      dailyVoiceSecondsLimit: plan.dailyVoiceSecondsLimit,
      maxContextChars: plan.maxContextChars,
      webSearchEnabled: plan.webSearchEnabled
    },
    models: visibleModels,
    autoModel: visibleModels.find((m) => m.isAutoModeCandidate && m.accessible)?.slug ?? null,
    voice: {
      sttProvider: voice.sttProvider,
      ttsProvider: voice.ttsProvider,
      maxRecordSeconds: voice.maxRecordSeconds,
      vadSilenceMs: voice.vadSilenceMs,
      languages: parseLanguages(voice.enabledLanguages).filter((l) => l.enabled)
    },
    system: {
      announcementBanner: system.announcementBanner,
      featureFlags: parseFeatureFlags(system.featureFlags),
      minSupportedIdeVersion: system.minSupportedIdeVersion,
      forceUpdate: system.forceUpdate,
      serviceDegraded: system.circuitBreakerTriggered
    },
    quota,
    fetchedAt: new Date().toISOString()
  })
})
