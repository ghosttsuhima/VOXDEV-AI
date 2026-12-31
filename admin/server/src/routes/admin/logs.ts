import { Router } from 'express'
import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '../../lib/prisma'
import { parseQuery } from '../../lib/validate'
import { FeatureTypeSchema, pageMeta, PaginationSchema, UsageStatusSchema } from './common'

export const logsRouter = Router()

const csv = <T extends z.ZodType<string, string>>(item: T) =>
  z
    .union([z.string(), z.array(z.string())])
    .optional()
    .transform((v) => (v === undefined ? undefined : (Array.isArray(v) ? v : v.split(',')).map((s) => s.trim()).filter(Boolean)))
    .pipe(z.array(item).optional())

const LogsQuerySchema = PaginationSchema.extend({
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
  status: csv(UsageStatusSchema),
  featureType: csv(FeatureTypeSchema),
  userId: z.string().trim().max(64).optional(),
  email: z.string().trim().max(254).optional(),
  modelSlug: z.string().trim().max(200).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  /** Live tail: only rows newer than this ISO timestamp. */
  after: z.coerce.date().optional()
})

logsRouter.get('/', async (req, res) => {
  const q = parseQuery(LogsQuerySchema, req)
  const createdAt: Prisma.DateTimeFilter = {}
  if (q.from) createdAt.gte = q.from
  if (q.to) createdAt.lte = q.to
  if (q.after) createdAt.gt = q.after

  const where: Prisma.UsageLogWhereInput = {
    ...(q.status?.length ? { status: { in: q.status } } : {}),
    ...(q.featureType?.length ? { featureType: { in: q.featureType } } : {}),
    ...(q.userId ? { userId: q.userId } : {}),
    ...(q.modelSlug ? { modelSlug: { contains: q.modelSlug, mode: 'insensitive' } } : {}),
    ...(q.email ? { user: { email: { contains: q.email, mode: 'insensitive' } } } : {}),
    ...(Object.keys(createdAt).length ? { createdAt } : {})
  }

  const [total, items] = await Promise.all([
    prisma.usageLog.count({ where }),
    prisma.usageLog.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
      include: { user: { select: { id: true, email: true, name: true, planTier: true } } }
    })
  ])
  res.json({ items, ...pageMeta(q.page, q.pageSize, total), serverTime: new Date().toISOString() })
})

const AuditQuerySchema = PaginationSchema.extend({
  targetType: z.string().trim().max(64).optional(),
  action: z.string().trim().max(64).optional()
})

export const auditRouter = Router()

auditRouter.get('/', async (req, res) => {
  const q = parseQuery(AuditQuerySchema, req)
  const where: Prisma.AdminAuditLogWhereInput = {
    ...(q.targetType ? { targetType: q.targetType } : {}),
    ...(q.action ? { action: { startsWith: q.action } } : {})
  }
  const [total, items] = await Promise.all([
    prisma.adminAuditLog.count({ where }),
    prisma.adminAuditLog.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
      include: { actor: { select: { id: true, email: true, name: true } } }
    })
  ])
  res.json({ items, ...pageMeta(q.page, q.pageSize, total) })
})
