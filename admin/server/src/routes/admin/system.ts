import { Router } from 'express'
import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '../../lib/prisma'
import { hoursAgo } from '../../lib/time'
import { parseBody } from '../../lib/validate'
import { currentUser } from '../../middleware/auth'
import { writeAudit } from '../../services/audit'
import { FeatureFlagsSchema, getSystemSetting, serializeSystemSetting } from '../../services/settings'
import { spendSince } from '../../services/spend'
import { diffFields } from './common'

export const systemRouter = Router()

const SystemBodySchema = z.object({
  dailySpendCapUsd: z.number().min(0).max(1_000_000),
  circuitBreakerTriggered: z.boolean(),
  minSupportedIdeVersion: z
    .string()
    .trim()
    .regex(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/, 'Use a semantic version like 1.2.0'),
  forceUpdate: z.boolean(),
  announcementBanner: z
    .string()
    .trim()
    .max(500)
    .nullable()
    .transform((v) => (v ? v : null)),
  featureFlags: FeatureFlagsSchema.refine((f) => Object.keys(f).length <= 100, 'Too many feature flags')
})

systemRouter.get('/', async (_req, res) => {
  const setting = await getSystemSetting()
  res.json({ ...serializeSystemSetting(setting), spend24hUsd: await spendSince(hoursAgo(24)) })
})

systemRouter.put('/', async (req, res) => {
  const body = parseBody(SystemBodySchema, req)
  const before = serializeSystemSetting(await getSystemSetting())
  const updated = await prisma.systemSetting.update({ where: { id: before.id }, data: body })
  const changes = diffFields(before as unknown as Record<string, unknown>, body)
  if (Object.keys(changes).length) {
    await writeAudit({
      actorId: currentUser(req).id,
      action: 'system.update',
      targetType: 'SystemSetting',
      targetId: before.id,
      changes: changes as Prisma.InputJsonValue
    })
  }
  res.json({ ...serializeSystemSetting(updated), spend24hUsd: await spendSince(hoursAgo(24)) })
})
