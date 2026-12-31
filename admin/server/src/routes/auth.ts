import { Router } from 'express'
import bcrypt from 'bcryptjs'
import { rateLimit } from 'express-rate-limit'
import { z } from 'zod'
import { env } from '../config/env'
import { HttpError } from '../lib/errors'
import { signAccessToken } from '../lib/jwt'
import { prisma } from '../lib/prisma'
import { publicUser } from '../lib/serialize'
import { parseBody } from '../lib/validate'
import { currentUser, requireAuth } from '../middleware/auth'

export const authRouter = Router()

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: { code: 'TOO_MANY_REQUESTS', message: 'Too many attempts, try again later' } }
})

const email = z.string().trim().toLowerCase().pipe(z.email().max(254))

const RegisterSchema = z.object({
  email,
  name: z.string().trim().min(1).max(80).optional(),
  password: z.string().min(8).max(200)
})

const LoginSchema = z.object({
  email,
  password: z.string().min(1).max(200)
})

// Constant-time-ish path for unknown emails so login timing doesn't reveal accounts.
const DUMMY_HASH = bcrypt.hashSync('voxdev-dummy-password', 10)

authRouter.post('/register', authLimiter, async (req, res) => {
  if (!env.ALLOW_SIGNUP) throw HttpError.forbidden('Sign-up is disabled on this server')
  const body = parseBody(RegisterSchema, req)
  const exists = await prisma.user.findUnique({ where: { email: body.email } })
  if (exists) throw HttpError.conflict('An account with this email already exists')
  const user = await prisma.user.create({
    data: {
      email: body.email,
      name: body.name || body.email.split('@')[0],
      passwordHash: await bcrypt.hash(body.password, 12),
      lastActiveAt: new Date()
    }
  })
  res.status(201).json({ token: signAccessToken({ sub: user.id, role: user.role }), user: publicUser(user) })
})

authRouter.post('/login', authLimiter, async (req, res) => {
  const body = parseBody(LoginSchema, req)
  const user = await prisma.user.findUnique({ where: { email: body.email } })
  const ok = await bcrypt.compare(body.password, user?.passwordHash ?? DUMMY_HASH)
  if (!user || !user.passwordHash || !ok) {
    throw new HttpError(401, 'INVALID_CREDENTIALS', 'Invalid email or password')
  }
  if (user.status !== 'ACTIVE') {
    throw new HttpError(403, 'ACCOUNT_SUSPENDED', 'This account is suspended. Contact support.')
  }
  const updated = await prisma.user.update({
    where: { id: user.id },
    data: { lastActiveAt: new Date() }
  })
  res.json({ token: signAccessToken({ sub: user.id, role: user.role }), user: publicUser(updated) })
})

authRouter.get('/me', requireAuth, async (req, res) => {
  res.json({ user: publicUser(currentUser(req)) })
})
