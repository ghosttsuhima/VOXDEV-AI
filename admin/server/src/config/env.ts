import 'dotenv/config'
import { z } from 'zod'

const boolish = z
  .enum(['true', 'false', '1', '0'])
  .optional()
  .transform((v) => v === 'true' || v === '1')

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  HOST: z.string().default('127.0.0.1'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_EXPIRES_IN: z.string().default('7d'),
  JWT_ISSUER: z.string().default('voxdev-control-plane'),
  CORS_ORIGINS: z.string().default(''),
  ALLOW_SIGNUP: boolish.default(true),
  /** Quota "day" boundary offset from UTC in minutes (330 = IST). */
  QUOTA_DAY_UTC_OFFSET_MINUTES: z.coerce.number().int().min(-720).max(840).default(330),
  TRUST_PROXY: boolish.default(false)
})

const parsed = EnvSchema.safeParse(process.env)
if (!parsed.success) {
  const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`)
  console.error(`Invalid environment configuration:\n${lines.join('\n')}`)
  process.exit(1)
}

export const env = parsed.data
export const corsOrigins = env.CORS_ORIGINS.split(',')
  .map((o) => o.trim())
  .filter(Boolean)
