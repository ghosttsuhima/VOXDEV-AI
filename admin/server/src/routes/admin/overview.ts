import { Router } from 'express'
import { env } from '../../config/env'
import { prisma } from '../../lib/prisma'
import { DAY_MS, hoursAgo, quotaDayKey, startOfQuotaDay } from '../../lib/time'
import { getSystemSetting } from '../../services/settings'

export const overviewRouter = Router()

type DailyRow = {
  day: string
  spend: number
  tokens_in: bigint
  tokens_out: bigint
  audio_seconds: number
  requests: bigint
  errors: bigint
  rate_limited: bigint
}

overviewRouter.get('/', async (_req, res) => {
  const since24h = hoursAgo(24)
  const since7d = new Date(startOfQuotaDay().getTime() - 6 * DAY_MS)
  const offset = env.QUOTA_DAY_UTC_OFFSET_MINUTES

  const [
    totalUsers,
    activeProUsers,
    suspendedUsers,
    activeUsers24h,
    spendAgg,
    requests24h,
    errors24h,
    rateLimited24h,
    latencyAgg,
    system,
    dailyRows,
    byFeature,
    topModels
  ] = await Promise.all([
    prisma.user.count(),
    prisma.user.count({ where: { planTier: { in: ['PRO', 'TEAM'] }, status: 'ACTIVE' } }),
    prisma.user.count({ where: { status: 'SUSPENDED' } }),
    prisma.user.count({ where: { lastActiveAt: { gte: since24h } } }),
    prisma.usageLog.aggregate({
      where: { createdAt: { gte: since24h } },
      _sum: { estimatedCostUsd: true, tokensIn: true, tokensOut: true }
    }),
    prisma.usageLog.count({ where: { createdAt: { gte: since24h } } }),
    prisma.usageLog.count({ where: { createdAt: { gte: since24h }, status: 'ERROR' } }),
    prisma.usageLog.count({ where: { createdAt: { gte: since24h }, status: 'RATE_LIMITED' } }),
    prisma.usageLog.aggregate({
      where: { createdAt: { gte: since24h }, status: 'SUCCESS', latencyMs: { not: null } },
      _avg: { latencyMs: true }
    }),
    getSystemSetting(),
    prisma.$queryRaw<DailyRow[]>`
      SELECT
        to_char("createdAt" + make_interval(mins => ${offset}::int), 'YYYY-MM-DD') AS day,
        COALESCE(SUM("estimatedCostUsd"), 0)::float8 AS spend,
        COALESCE(SUM("tokensIn"), 0)::bigint AS tokens_in,
        COALESCE(SUM("tokensOut"), 0)::bigint AS tokens_out,
        COALESCE(SUM("audioSeconds"), 0)::float8 AS audio_seconds,
        COUNT(*)::bigint AS requests,
        COUNT(*) FILTER (WHERE "status" = 'ERROR')::bigint AS errors,
        COUNT(*) FILTER (WHERE "status" = 'RATE_LIMITED')::bigint AS rate_limited
      FROM "UsageLog"
      WHERE "createdAt" >= ${since7d}
      GROUP BY 1
      ORDER BY 1`,
    prisma.usageLog.groupBy({
      by: ['featureType'],
      where: { createdAt: { gte: since24h } },
      _count: { _all: true },
      _sum: { estimatedCostUsd: true }
    }),
    prisma.usageLog.groupBy({
      by: ['modelSlug'],
      where: { createdAt: { gte: since7d }, modelSlug: { not: null } },
      _count: { _all: true },
      _sum: { estimatedCostUsd: true, tokensIn: true, tokensOut: true },
      orderBy: { _sum: { estimatedCostUsd: 'desc' } },
      take: 10
    })
  ])

  const byDay = new Map(dailyRows.map((r) => [r.day, r]))
  const daily = Array.from({ length: 7 }, (_, i) => {
    const key = quotaDayKey(new Date(since7d.getTime() + i * DAY_MS + 60_000))
    const row = byDay.get(key)
    return {
      date: key,
      spendUsd: row ? Number(row.spend) : 0,
      tokensIn: row ? Number(row.tokens_in) : 0,
      tokensOut: row ? Number(row.tokens_out) : 0,
      audioSeconds: row ? Number(row.audio_seconds) : 0,
      requests: row ? Number(row.requests) : 0,
      errors: row ? Number(row.errors) : 0,
      rateLimited: row ? Number(row.rate_limited) : 0
    }
  })

  const spend24h = spendAgg._sum.estimatedCostUsd ?? 0
  res.json({
    kpis: {
      totalUsers,
      activeProUsers,
      suspendedUsers,
      activeUsers24h,
      spend24hUsd: spend24h,
      dailySpendCapUsd: system.dailySpendCapUsd,
      spendCapUsedPct: system.dailySpendCapUsd > 0 ? (spend24h / system.dailySpendCapUsd) * 100 : 0,
      circuitBreakerTriggered: system.circuitBreakerTriggered,
      requests24h,
      errors24h,
      rateLimited24h,
      errorRatePct: requests24h > 0 ? (errors24h / requests24h) * 100 : 0,
      avgLatencyMs24h: Math.round(latencyAgg._avg.latencyMs ?? 0),
      tokensIn24h: spendAgg._sum.tokensIn ?? 0,
      tokensOut24h: spendAgg._sum.tokensOut ?? 0
    },
    daily,
    byFeature24h: byFeature.map((f) => ({
      featureType: f.featureType,
      requests: f._count._all,
      spendUsd: f._sum.estimatedCostUsd ?? 0
    })),
    topModels7d: topModels.map((m) => ({
      modelSlug: m.modelSlug,
      requests: m._count._all,
      spendUsd: m._sum.estimatedCostUsd ?? 0,
      tokensIn: m._sum.tokensIn ?? 0,
      tokensOut: m._sum.tokensOut ?? 0
    })),
    generatedAt: new Date().toISOString()
  })
})
