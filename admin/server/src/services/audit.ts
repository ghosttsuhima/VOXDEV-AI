import type { Prisma } from '@prisma/client'
import { prisma } from '../lib/prisma'

export async function writeAudit(input: {
  actorId: string
  action: string
  targetType: string
  targetId?: string | null
  changes?: Prisma.InputJsonValue
}): Promise<void> {
  try {
    await prisma.adminAuditLog.create({
      data: {
        actorId: input.actorId,
        action: input.action,
        targetType: input.targetType,
        targetId: input.targetId ?? null,
        changes: input.changes
      }
    })
  } catch (error) {
    console.error('[audit] failed to write audit log', error)
  }
}
