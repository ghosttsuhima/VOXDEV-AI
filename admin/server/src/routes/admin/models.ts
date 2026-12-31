import { Router } from 'express'
import type { AiModel, Prisma } from '@prisma/client'
import { z } from 'zod'
import { HttpError } from '../../lib/errors'
import { prisma } from '../../lib/prisma'
import { parseBody, parseParams } from '../../lib/validate'
import { currentUser } from '../../middleware/auth'
import { writeAudit } from '../../services/audit'
import { diffFields, IdParamsSchema, ModelAccessTierSchema, ProviderSchema } from './common'

export const modelsRouter = Router()

const slug = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:/@-]*$/, 'Slug may contain letters, digits and . _ : / @ -')
const cost = z.number().min(0).max(10_000)

const ModelBaseSchema = z.object({
  slug,
  displayName: z.string().trim().min(1).max(120),
  provider: ProviderSchema,
  minPlan: ModelAccessTierSchema.default('FREE'),
  isEnabled: z.boolean().default(true),
  isAutoModeCandidate: z.boolean().default(false),
  priorityOrder: z.number().int().min(0).max(1_000_000).optional(),
  fallbackSlug: slug.nullable().default(null),
  inputCostPer1M: cost.default(0),
  outputCostPer1M: cost.default(0)
})

const PatchModelSchema = z
  .object({
    slug,
    displayName: z.string().trim().min(1).max(120),
    provider: ProviderSchema,
    minPlan: ModelAccessTierSchema,
    isEnabled: z.boolean(),
    isAutoModeCandidate: z.boolean(),
    priorityOrder: z.number().int().min(0).max(1_000_000),
    fallbackSlug: slug.nullable(),
    inputCostPer1M: cost,
    outputCostPer1M: cost
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Provide at least one field to update')

const ReorderSchema = z.object({
  ids: z.array(z.string().trim().min(1)).min(1).max(500)
})

/** Rejects unknown fallbacks, self-references and cycles across the whole chain. */
function assertValidFallback(models: AiModel[], targetSlug: string, fallbackSlug: string | null): void {
  if (!fallbackSlug) return
  if (fallbackSlug === targetSlug) throw HttpError.badRequest('A model cannot fall back to itself')
  const bySlug = new Map(models.map((m) => [m.slug, m.fallbackSlug]))
  if (!bySlug.has(fallbackSlug)) throw HttpError.badRequest(`Fallback model "${fallbackSlug}" does not exist`)
  bySlug.set(targetSlug, fallbackSlug)
  const seen = new Set<string>([targetSlug])
  let cursor: string | null | undefined = fallbackSlug
  while (cursor) {
    if (seen.has(cursor)) {
      throw HttpError.badRequest(`Fallback chain would loop: ${[...seen, cursor].join(' → ')}`)
    }
    seen.add(cursor)
    cursor = bySlug.get(cursor)
  }
}

modelsRouter.get('/', async (_req, res) => {
  const models = await prisma.aiModel.findMany({ orderBy: [{ priorityOrder: 'asc' }, { createdAt: 'asc' }] })
  res.json({ items: models })
})

modelsRouter.post('/', async (req, res) => {
  const body = parseBody(ModelBaseSchema, req)
  const models = await prisma.aiModel.findMany()
  if (models.some((m) => m.slug === body.slug)) throw HttpError.conflict(`Model "${body.slug}" already exists`)
  assertValidFallback(models, body.slug, body.fallbackSlug)
  const priorityOrder = body.priorityOrder ?? Math.max(0, ...models.map((m) => m.priorityOrder)) + 10
  const model = await prisma.aiModel.create({ data: { ...body, priorityOrder } })
  await writeAudit({
    actorId: currentUser(req).id,
    action: 'model.create',
    targetType: 'AiModel',
    targetId: model.id,
    changes: body as Prisma.InputJsonValue
  })
  res.status(201).json(model)
})

modelsRouter.post('/reorder', async (req, res) => {
  const { ids } = parseBody(ReorderSchema, req)
  if (new Set(ids).size !== ids.length) throw HttpError.badRequest('Duplicate ids in reorder list')
  const models = await prisma.aiModel.findMany({ select: { id: true } })
  const known = new Set(models.map((m) => m.id))
  const unknown = ids.filter((id) => !known.has(id))
  if (unknown.length) throw HttpError.badRequest('Unknown model ids', { unknown })
  // Models omitted from the list keep their relative order after the listed ones.
  const rest = models.map((m) => m.id).filter((id) => !ids.includes(id))
  const ordered = [...ids, ...rest]
  await prisma.$transaction(
    ordered.map((id, index) =>
      prisma.aiModel.update({ where: { id }, data: { priorityOrder: (index + 1) * 10 } })
    )
  )
  await writeAudit({
    actorId: currentUser(req).id,
    action: 'model.reorder',
    targetType: 'AiModel',
    changes: { order: ordered }
  })
  const items = await prisma.aiModel.findMany({ orderBy: { priorityOrder: 'asc' } })
  res.json({ items })
})

modelsRouter.patch('/:id', async (req, res) => {
  const { id } = parseParams(IdParamsSchema, req)
  const body = parseBody(PatchModelSchema, req)
  const models = await prisma.aiModel.findMany()
  const before = models.find((m) => m.id === id)
  if (!before) throw HttpError.notFound('Model not found')

  const nextSlug = body.slug ?? before.slug
  if (body.slug && body.slug !== before.slug && models.some((m) => m.slug === body.slug)) {
    throw HttpError.conflict(`Model "${body.slug}" already exists`)
  }
  const others = models.map((m) =>
    m.id === id ? m : { ...m, fallbackSlug: m.fallbackSlug === before.slug ? nextSlug : m.fallbackSlug }
  )
  const renamed = others.map((m) => (m.id === id ? { ...m, slug: nextSlug } : m))
  assertValidFallback(
    renamed,
    nextSlug,
    body.fallbackSlug !== undefined ? body.fallbackSlug : before.fallbackSlug
  )

  const updated = await prisma.$transaction(async (tx) => {
    const model = await tx.aiModel.update({ where: { id }, data: body })
    if (body.slug && body.slug !== before.slug) {
      await tx.aiModel.updateMany({ where: { fallbackSlug: before.slug }, data: { fallbackSlug: body.slug } })
    }
    return model
  })

  const changes = diffFields(before as unknown as Record<string, unknown>, body)
  if (Object.keys(changes).length) {
    await writeAudit({
      actorId: currentUser(req).id,
      action: 'model.update',
      targetType: 'AiModel',
      targetId: id,
      changes: changes as Prisma.InputJsonValue
    })
  }
  res.json(updated)
})

modelsRouter.delete('/:id', async (req, res) => {
  const { id } = parseParams(IdParamsSchema, req)
  const model = await prisma.aiModel.findUnique({ where: { id } })
  if (!model) throw HttpError.notFound('Model not found')
  await prisma.$transaction([
    prisma.aiModel.updateMany({ where: { fallbackSlug: model.slug }, data: { fallbackSlug: null } }),
    prisma.aiModel.delete({ where: { id } })
  ])
  await writeAudit({
    actorId: currentUser(req).id,
    action: 'model.delete',
    targetType: 'AiModel',
    targetId: id,
    changes: { slug: model.slug }
  })
  res.status(204).end()
})
