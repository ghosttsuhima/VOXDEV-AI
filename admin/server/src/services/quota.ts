import type { PlanConfig, User } from '@prisma/client'
import { prisma } from '../lib/prisma'
import { nextQuotaReset, startOfQuotaDay } from '../lib/time'

export type QuotaBucket = { used: number; limit: number; remaining: number }

export type QuotaSnapshot = {
  chat: QuotaBucket
  proModel: QuotaBucket
  voiceSeconds: QuotaBucket
  windowStart: string
  resetsAt: string
}

/** Usage before max(start of quota day, admin reset) is ignored. */
export function quotaWindowStart(user: Pick<User, 'quotaResetAt'>, now = new Date()): Date {
  const dayStart = startOfQuotaDay(now)
  return user.quotaResetAt && user.quotaResetAt > dayStart ? user.quotaResetAt : dayStart
}

function bucket(used: number, limit: number): QuotaBucket {
  const safeLimit = Math.max(0, limit)
  return { used, limit: safeLimit, remaining: Math.max(0, safeLimit - used) }
}

export async function getQuotaSnapshot(
  user: Pick<User, 'id' | 'quotaResetAt' | 'customDailyChatBonus' | 'customDailyVoiceBonus'>,
  plan: PlanConfig,
  now = new Date()
): Promise<QuotaSnapshot> {
  const since = quotaWindowStart(user, now)
  const base = { userId: user.id, status: 'SUCCESS' as const, createdAt: { gte: since } }

  const [chatUsed, proUsed, voiceAgg] = await Promise.all([
    prisma.usageLog.count({ where: { ...base, featureType: { in: ['CHAT', 'AGENT_EDIT'] } } }),
    prisma.usageLog.count({
      where: { ...base, featureType: { in: ['CHAT', 'AGENT_EDIT'] }, isProModel: true }
    }),
    prisma.usageLog.aggregate({
      where: { ...base, featureType: { in: ['VOICE_STT', 'VOICE_TTS'] } },
      _sum: { audioSeconds: true }
    })
  ])

  const voiceUsed = Math.round((voiceAgg._sum.audioSeconds ?? 0) * 10) / 10

  return {
    chat: bucket(chatUsed, plan.dailyChatLimit + user.customDailyChatBonus),
    proModel: bucket(proUsed, plan.dailyProModelLimit),
    voiceSeconds: bucket(voiceUsed, plan.dailyVoiceSecondsLimit + user.customDailyVoiceBonus),
    windowStart: since.toISOString(),
    resetsAt: nextQuotaReset(now).toISOString()
  }
}

/** Today's successful chat count for many users at once (admin user table). */
export async function chatUsageTodayByUser(
  users: Array<Pick<User, 'id' | 'quotaResetAt'>>
): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  if (!users.length) return out
  const dayStart = startOfQuotaDay()
  const rows = await prisma.usageLog.groupBy({
    by: ['userId'],
    where: {
      userId: { in: users.map((u) => u.id) },
      status: 'SUCCESS',
      featureType: { in: ['CHAT', 'AGENT_EDIT'] },
      createdAt: { gte: dayStart }
    },
    _count: { _all: true }
  })
  const needsExact = users.filter((u) => u.quotaResetAt && u.quotaResetAt > dayStart)
  for (const row of rows) out.set(row.userId, row._count._all)
  // Users reset today need a per-user count from their reset instant.
  await Promise.all(
    needsExact.map(async (u) => {
      out.set(
        u.id,
        await prisma.usageLog.count({
          where: {
            userId: u.id,
            status: 'SUCCESS',
            featureType: { in: ['CHAT', 'AGENT_EDIT'] },
            createdAt: { gte: u.quotaResetAt! }
          }
        })
      )
    })
  )
  return out
}
