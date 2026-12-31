import type { AiModel, FeatureType, VoiceConfig } from '@prisma/client'
import { prisma } from '../lib/prisma'
import { hoursAgo } from '../lib/time'
import { getSystemSetting } from './settings'

export async function spendSince(since: Date): Promise<number> {
  const agg = await prisma.usageLog.aggregate({
    where: { createdAt: { gte: since } },
    _sum: { estimatedCostUsd: true }
  })
  return agg._sum.estimatedCostUsd ?? 0
}

export function estimateCostUsd(input: {
  featureType: FeatureType
  model: Pick<AiModel, 'inputCostPer1M' | 'outputCostPer1M'> | null
  tokensIn: number
  tokensOut: number
  audioSeconds: number
  voice: Pick<VoiceConfig, 'sttCostPerMinuteUsd' | 'ttsCostPerMinuteUsd'>
}): number {
  if (input.featureType === 'VOICE_STT') {
    return (input.audioSeconds / 60) * input.voice.sttCostPerMinuteUsd
  }
  if (input.featureType === 'VOICE_TTS') {
    return (input.audioSeconds / 60) * input.voice.ttsCostPerMinuteUsd
  }
  if (!input.model) return 0
  return (
    (input.tokensIn * input.model.inputCostPer1M + input.tokensOut * input.model.outputCostPer1M) /
    1_000_000
  )
}

let lastCheck = 0
const CHECK_INTERVAL_MS = 15_000

/**
 * Trips the circuit breaker when rolling 24h spend reaches the daily cap.
 * Only an admin un-trips it (after raising the cap or once spend falls back).
 */
export async function evaluateCircuitBreaker(force = false): Promise<boolean> {
  const now = Date.now()
  if (!force && now - lastCheck < CHECK_INTERVAL_MS) {
    const setting = await getSystemSetting()
    return setting.circuitBreakerTriggered
  }
  lastCheck = now
  const setting = await getSystemSetting()
  if (setting.circuitBreakerTriggered) return true
  if (setting.dailySpendCapUsd <= 0) return false
  const spend = await spendSince(hoursAgo(24))
  if (spend >= setting.dailySpendCapUsd) {
    await prisma.systemSetting.update({
      where: { id: setting.id },
      data: { circuitBreakerTriggered: true }
    })
    console.warn(
      `[circuit-breaker] TRIPPED: 24h spend $${spend.toFixed(4)} >= cap $${setting.dailySpendCapUsd}`
    )
    return true
  }
  return false
}
