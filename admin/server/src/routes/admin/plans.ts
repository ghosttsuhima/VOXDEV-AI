import { Router } from 'express'
import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '../../lib/prisma'
import { parseBody, parseParams } from '../../lib/validate'
import { currentUser } from '../../middleware/auth'
import { writeAudit } from '../../services/audit'
import { getPlanConfig } from '../../services/settings'
import { diffFields, PlanTierSchema } from './common'

export const plansRouter = Router()

const TIERS = ['FREE', 'PRO', 'TEAM'] as const

const PlanBodySchema = z.object({
  dailyChatLimit: z.number().int().min(0).max(1_000_000),
  dailyProModelLimit: z.number().int().min(0).max(1_000_000),
  dailyVoiceSecondsLimit: z.number().int().min(0).max(86_400),
  maxContextChars: z.number().int().min(1_000).max(10_000_000),
  webSearchEnabled: z.boolean()
})

plansRouter.get('/', async (_req, res) => {
  const items = await Promise.all(TIERS.map((tier) => getPlanConfig(tier)))
  const counts = await prisma.user.groupBy({ by: ['planTier'], _count: { _all: true } })
  const userCounts = Object.fromEntries(counts.map((c) => [c.planTier, c._count._all]))
  res.json({ items: items.map((p) => ({ ...p, userCount: userCounts[p.tier] ?? 0 })) })
})

plansRouter.put('/:tier', async (req, res) => {
  const { tier } = parseParams(z.object({ tier: PlanTierSchema }), req)
  const body = parseBody(PlanBodySchema, req)
  const before = await getPlanConfig(tier)
  const plan = await prisma.planConfig.update({ where: { tier }, data: body })
  const changes = diffFields(before as unknown as Record<string, unknown>, body)
  if (Object.keys(changes).length) {
    await writeAudit({
      actorId: currentUser(req).id,
      action: 'plan.update',
      targetType: 'PlanConfig',
      targetId: tier,
      changes: changes as Prisma.InputJsonValue
    })
  }
  res.json(plan)
})
