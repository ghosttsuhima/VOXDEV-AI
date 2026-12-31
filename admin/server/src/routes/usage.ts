import { Router } from 'express'
import { z } from 'zod'
import { parseBody } from '../lib/validate'
import { currentUser, requireAuth } from '../middleware/auth'
import { preflight, reportUsage } from '../services/policy'

export const usageRouter = Router()

const FeatureTypeSchema = z.enum(['CHAT', 'AGENT_EDIT', 'VOICE_STT', 'VOICE_TTS', 'WEB_SEARCH'])
const ProviderSchema = z.enum(['GROQ', 'GEMINI', 'OPENROUTER', 'OLLAMA_CLOUD'])

const PreflightSchema = z.object({
  featureType: FeatureTypeSchema,
  modelSlug: z.string().trim().min(1).max(200).optional(),
  autoMode: z.boolean().optional(),
  providers: z.array(ProviderSchema).max(10).optional(),
  contextChars: z.number().int().min(0).max(50_000_000).optional()
})

const ReportSchema = z.object({
  featureType: FeatureTypeSchema,
  modelSlug: z.string().trim().min(1).max(200).optional(),
  tokensIn: z.number().int().min(0).max(10_000_000).default(0),
  tokensOut: z.number().int().min(0).max(10_000_000).default(0),
  audioSeconds: z.number().min(0).max(24 * 3600).default(0),
  latencyMs: z.number().int().min(0).max(3_600_000).optional(),
  status: z.enum(['SUCCESS', 'ERROR']),
  errorMessage: z.string().max(2000).optional()
})

/** IDE asks before every AI/voice call: quotas, plan gates, model fallback, circuit breaker. */
usageRouter.post('/preflight', requireAuth, async (req, res) => {
  const body = parseBody(PreflightSchema, req)
  const result = await preflight(currentUser(req), body)
  if (result.allowed) {
    res.json(result)
    return
  }
  const status = result.code.startsWith('QUOTA_') ? 429 : result.code === 'CIRCUIT_BREAKER' ? 503 : 403
  res.status(status).json(result)
})

/** IDE reports the outcome of a call; cost is computed server-side from AiModel/VoiceConfig. */
usageRouter.post('/report', requireAuth, async (req, res) => {
  const body = parseBody(ReportSchema, req)
  const result = await reportUsage(currentUser(req), body)
  res.status(201).json(result)
})
