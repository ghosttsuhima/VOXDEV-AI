import { Router } from 'express'
import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '../../lib/prisma'
import { parseBody } from '../../lib/validate'
import { currentUser } from '../../middleware/auth'
import { writeAudit } from '../../services/audit'
import { getVoiceConfig, LanguageEntrySchema, serializeVoiceConfig } from '../../services/settings'
import { diffFields } from './common'

export const voiceRouter = Router()

const VoiceBodySchema = z.object({
  sttProvider: z.enum(['DEEPGRAM_NOVA3', 'GROQ_WHISPER', 'LOCAL_WHISPER']),
  ttsProvider: z.enum(['HEYGEN_TURBO', 'ELEVENLABS_FLASH', 'SARVAM_AI']),
  maxRecordSeconds: z.number().int().min(3).max(600),
  vadSilenceMs: z.number().int().min(200).max(10_000),
  enabledLanguages: z
    .array(LanguageEntrySchema)
    .min(1)
    .max(100)
    .refine((langs) => new Set(langs.map((l) => l.code)).size === langs.length, 'Language codes must be unique')
    .refine((langs) => langs.some((l) => l.enabled), 'Enable at least one language'),
  sttCostPerMinuteUsd: z.number().min(0).max(100).optional(),
  ttsCostPerMinuteUsd: z.number().min(0).max(100).optional()
})

voiceRouter.get('/', async (_req, res) => {
  res.json(serializeVoiceConfig(await getVoiceConfig()))
})

voiceRouter.put('/', async (req, res) => {
  const body = parseBody(VoiceBodySchema, req)
  const before = serializeVoiceConfig(await getVoiceConfig())
  const updated = await prisma.voiceConfig.update({ where: { id: before.id }, data: body })
  const changes = diffFields(before as unknown as Record<string, unknown>, body)
  if (Object.keys(changes).length) {
    await writeAudit({
      actorId: currentUser(req).id,
      action: 'voice.update',
      targetType: 'VoiceConfig',
      targetId: before.id,
      changes: changes as Prisma.InputJsonValue
    })
  }
  res.json(serializeVoiceConfig(updated))
})
