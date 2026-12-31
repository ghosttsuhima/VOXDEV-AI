import type { NextFunction, Request, Response } from 'express'
import type { User } from '@prisma/client'
import { HttpError } from '../lib/errors'
import { verifyAccessToken } from '../lib/jwt'
import { prisma } from '../lib/prisma'

declare module 'express-serve-static-core' {
  interface Request {
    user?: User
  }
}

const LAST_ACTIVE_THROTTLE_MS = 5 * 60 * 1000

function bearerToken(req: Request): string | null {
  const header = req.headers.authorization
  if (!header) return null
  const [scheme, token] = header.split(' ')
  if (scheme?.toLowerCase() !== 'bearer' || !token) return null
  return token.trim()
}

/**
 * Verifies the JWT, then loads the user fresh from the database so suspensions
 * and role changes take effect immediately (token claims are never trusted alone).
 */
async function authenticate(req: Request): Promise<User> {
  const token = bearerToken(req)
  if (!token) throw HttpError.unauthorized()

  let userId: string
  try {
    userId = verifyAccessToken(token).sub
  } catch {
    throw HttpError.unauthorized('Invalid or expired token')
  }

  const user = await prisma.user.findUnique({ where: { id: userId } })
  if (!user) throw HttpError.unauthorized('Account no longer exists')
  if (user.status !== 'ACTIVE') {
    throw new HttpError(403, 'ACCOUNT_SUSPENDED', 'This account is suspended')
  }

  const now = Date.now()
  if (!user.lastActiveAt || now - user.lastActiveAt.getTime() > LAST_ACTIVE_THROTTLE_MS) {
    const lastActiveAt = new Date(now)
    user.lastActiveAt = lastActiveAt
    void prisma.user
      .update({ where: { id: user.id }, data: { lastActiveAt } })
      .catch(() => undefined)
  }
  return user
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  req.user = await authenticate(req)
  next()
}

export async function requireSuperAdmin(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  const user = await authenticate(req)
  if (user.role !== 'SUPER_ADMIN') {
    throw HttpError.forbidden('Super Admin access required')
  }
  req.user = user
  next()
}

export function currentUser(req: Request): User {
  if (!req.user) throw HttpError.unauthorized()
  return req.user
}
