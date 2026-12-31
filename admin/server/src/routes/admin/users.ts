import { Router } from 'express'
import bcrypt from 'bcryptjs'
import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import { HttpError } from '../../lib/errors'
import { prisma } from '../../lib/prisma'
import { publicUser } from '../../lib/serialize'
import { parseBody, parseParams, parseQuery } from '../../lib/validate'
import { currentUser } from '../../middleware/auth'
import { writeAudit } from '../../services/audit'
import { chatUsageTodayByUser, getQuotaSnapshot } from '../../services/quota'
import { getPlanConfig } from '../../services/settings'
import {
  diffFields,
  IdParamsSchema,
  pageMeta,
  PaginationSchema,
  PlanTierSchema,
  UserRoleSchema,
  UserStatusSchema
} from './common'

export const usersRouter = Router()

const ListQuerySchema = PaginationSchema.extend({
  search: z.string().trim().max(254).optional(),
  status: UserStatusSchema.optional(),
  planTier: PlanTierSchema.optional(),
  role: UserRoleSchema.optional(),
  sort: z.enum(['createdAt', 'lastActiveAt', 'email']).default('createdAt'),
  order: z.enum(['asc', 'desc']).default('desc')
})

const BonusSchema = z.number().int().min(0).max(1_000_000)

const CreateUserSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  name: z.string().trim().min(1).max(80),
  password: z.string().min(8).max(200),
  planTier: PlanTierSchema.default('FREE'),
  role: UserRoleSchema.default('USER')
})

const PatchUserSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    planTier: PlanTierSchema,
    status: UserStatusSchema,
    role: UserRoleSchema,
    customDailyChatBonus: BonusSchema,
    customDailyVoiceBonus: BonusSchema
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Provide at least one field to update')

usersRouter.get('/', async (req, res) => {
  const q = parseQuery(ListQuerySchema, req)
  const where: Prisma.UserWhereInput = {
    ...(q.status ? { status: q.status } : {}),
    ...(q.planTier ? { planTier: q.planTier } : {}),
    ...(q.role ? { role: q.role } : {}),
    ...(q.search
      ? {
          OR: [
            { email: { contains: q.search, mode: 'insensitive' } },
            { name: { contains: q.search, mode: 'insensitive' } }
          ]
        }
      : {})
  }
  const orderBy: Prisma.UserOrderByWithRelationInput =
    q.sort === 'lastActiveAt'
      ? { lastActiveAt: { sort: q.order, nulls: 'last' } }
      : { [q.sort]: q.order }

  const [total, users] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      orderBy,
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize
    })
  ])
  const usage = await chatUsageTodayByUser(users)
  res.json({
    items: users.map((u) => ({ ...publicUser(u), chatUsedToday: usage.get(u.id) ?? 0 })),
    ...pageMeta(q.page, q.pageSize, total)
  })
})

usersRouter.post('/', async (req, res) => {
  const body = parseBody(CreateUserSchema, req)
  const exists = await prisma.user.findUnique({ where: { email: body.email } })
  if (exists) throw HttpError.conflict('An account with this email already exists')
  const user = await prisma.user.create({
    data: {
      email: body.email,
      name: body.name,
      passwordHash: await bcrypt.hash(body.password, 12),
      planTier: body.planTier,
      role: body.role
    }
  })
  await writeAudit({
    actorId: currentUser(req).id,
    action: 'user.create',
    targetType: 'User',
    targetId: user.id,
    changes: { email: user.email, planTier: user.planTier, role: user.role }
  })
  res.status(201).json(publicUser(user))
})

usersRouter.get('/:id', async (req, res) => {
  const { id } = parseParams(IdParamsSchema, req)
  const user = await prisma.user.findUnique({ where: { id } })
  if (!user) throw HttpError.notFound('User not found')
  const plan = await getPlanConfig(user.planTier)
  const [quota, recentLogs, lifetime] = await Promise.all([
    getQuotaSnapshot(user, plan),
    prisma.usageLog.findMany({ where: { userId: id }, orderBy: { createdAt: 'desc' }, take: 20 }),
    prisma.usageLog.aggregate({
      where: { userId: id },
      _count: { _all: true },
      _sum: { estimatedCostUsd: true, tokensIn: true, tokensOut: true }
    })
  ])
  res.json({
    user: publicUser(user),
    quota,
    lifetime: {
      requests: lifetime._count._all,
      spendUsd: lifetime._sum.estimatedCostUsd ?? 0,
      tokensIn: lifetime._sum.tokensIn ?? 0,
      tokensOut: lifetime._sum.tokensOut ?? 0
    },
    recentLogs
  })
})

usersRouter.patch('/:id', async (req, res) => {
  const { id } = parseParams(IdParamsSchema, req)
  const body = parseBody(PatchUserSchema, req)
  const actor = currentUser(req)
  const before = await prisma.user.findUnique({ where: { id } })
  if (!before) throw HttpError.notFound('User not found')

  if (id === actor.id) {
    if (body.status === 'SUSPENDED') throw HttpError.badRequest('You cannot suspend your own account')
    if (body.role === 'USER') throw HttpError.badRequest('You cannot remove your own Super Admin role')
  }
  const losingAdmin =
    before.role === 'SUPER_ADMIN' &&
    before.status === 'ACTIVE' &&
    (body.role === 'USER' || body.status === 'SUSPENDED')
  if (losingAdmin) {
    const activeAdmins = await prisma.user.count({ where: { role: 'SUPER_ADMIN', status: 'ACTIVE' } })
    if (activeAdmins <= 1) throw HttpError.badRequest('At least one active Super Admin must remain')
  }

  const updated = await prisma.user.update({ where: { id }, data: body })
  const changes = diffFields(before as unknown as Record<string, unknown>, body)
  if (Object.keys(changes).length) {
    await writeAudit({
      actorId: actor.id,
      action: 'user.update',
      targetType: 'User',
      targetId: id,
      changes: changes as Prisma.InputJsonValue
    })
  }
  res.json(publicUser(updated))
})

usersRouter.post('/:id/reset-quota', async (req, res) => {
  const { id } = parseParams(IdParamsSchema, req)
  const exists = await prisma.user.findUnique({ where: { id }, select: { id: true } })
  if (!exists) throw HttpError.notFound('User not found')
  const user = await prisma.user.update({ where: { id }, data: { quotaResetAt: new Date() } })
  await writeAudit({
    actorId: currentUser(req).id,
    action: 'user.reset_quota',
    targetType: 'User',
    targetId: id,
    changes: { quotaResetAt: user.quotaResetAt?.toISOString() ?? null }
  })
  const quota = await getQuotaSnapshot(user, await getPlanConfig(user.planTier))
  res.json({ user: publicUser(user), quota })
})
