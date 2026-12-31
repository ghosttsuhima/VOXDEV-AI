import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import { rateLimit } from 'express-rate-limit'
import { corsOrigins, env } from './config/env'
import { errorHandler, notFoundHandler } from './lib/errors'
import { prisma } from './lib/prisma'
import { adminRouter } from './routes/admin'
import { authRouter } from './routes/auth'
import { configRouter } from './routes/config'
import { usageRouter } from './routes/usage'

export function createApp(): express.Express {
  const app = express()
  app.disable('x-powered-by')
  if (env.TRUST_PROXY) app.set('trust proxy', 1)

  app.use(helmet())
  app.use(
    cors({
      // The Electron main process calls the API server-to-server (no Origin header).
      origin: (origin, cb) => cb(null, !origin || corsOrigins.includes(origin)),
      credentials: false
    })
  )
  app.use(express.json({ limit: '1mb' }))
  app.use(
    '/api',
    rateLimit({
      windowMs: 60 * 1000,
      limit: 600,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      message: { error: { code: 'TOO_MANY_REQUESTS', message: 'Too many requests' } }
    })
  )

  app.get('/health', async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`
      res.json({ ok: true, db: 'up', time: new Date().toISOString() })
    } catch {
      res.status(503).json({ ok: false, db: 'down' })
    }
  })

  app.use('/api/auth', authRouter)
  app.use('/api/config', configRouter)
  app.use('/api/usage', usageRouter)
  app.use('/api/admin', adminRouter)

  app.use(notFoundHandler)
  app.use(errorHandler)
  return app
}
