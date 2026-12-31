import 'dotenv/config'
import bcrypt from 'bcryptjs'
import { PrismaClient, type FeatureType, type UsageStatus } from '@prisma/client'
import {
  DEFAULT_MODELS,
  DEFAULT_PLANS,
  DEFAULT_SYSTEM_SETTING,
  DEFAULT_VOICE_CONFIG,
  SINGLETON_ID
} from '../src/domain/defaults'

const prisma = new PrismaClient()

/**
 * Idempotent: config rows are only created when missing so re-seeding never
 * overwrites values a Super Admin already changed. Pass SEED_FORCE=true to reset them.
 */
const force = process.env.SEED_FORCE === 'true'

async function seedPlans(): Promise<void> {
  for (const plan of DEFAULT_PLANS) {
    await prisma.planConfig.upsert({
      where: { tier: plan.tier },
      create: plan,
      update: force ? plan : {}
    })
  }
  console.log(`✓ plans (${DEFAULT_PLANS.map((p) => p.tier).join(', ')})`)
}

async function seedModels(): Promise<void> {
  for (const model of DEFAULT_MODELS) {
    await prisma.aiModel.upsert({
      where: { slug: model.slug },
      create: model,
      update: force ? model : {}
    })
  }
  console.log(`✓ models (${DEFAULT_MODELS.length})`)
}

async function seedVoice(): Promise<void> {
  await prisma.voiceConfig.upsert({
    where: { id: SINGLETON_ID },
    create: { id: SINGLETON_ID, ...DEFAULT_VOICE_CONFIG },
    update: force ? DEFAULT_VOICE_CONFIG : {}
  })
  console.log(`✓ voice config (${DEFAULT_VOICE_CONFIG.enabledLanguages.length} languages)`)
}

async function seedSystem(): Promise<void> {
  await prisma.systemSetting.upsert({
    where: { id: SINGLETON_ID },
    create: { id: SINGLETON_ID, ...DEFAULT_SYSTEM_SETTING },
    update: force ? DEFAULT_SYSTEM_SETTING : {}
  })
  console.log('✓ system settings')
}

async function seedSuperAdmin(): Promise<void> {
  const email = (process.env.SEED_ADMIN_EMAIL || 'admin@voxdev.ai').trim().toLowerCase()
  const password = process.env.SEED_ADMIN_PASSWORD
  if (!password || password.length < 10) {
    throw new Error('SEED_ADMIN_PASSWORD must be set (min 10 chars) to create the Super Admin.')
  }
  const existing = await prisma.user.findUnique({ where: { email } })
  const resetPassword = !existing?.passwordHash || process.env.SEED_ADMIN_RESET_PASSWORD === 'true'
  await prisma.user.upsert({
    where: { email },
    create: {
      email,
      name: process.env.SEED_ADMIN_NAME || 'VOXDEV Super Admin',
      passwordHash: await bcrypt.hash(password, 12),
      role: 'SUPER_ADMIN',
      status: 'ACTIVE',
      planTier: 'TEAM'
    },
    update: {
      role: 'SUPER_ADMIN',
      status: 'ACTIVE',
      ...(resetPassword ? { passwordHash: await bcrypt.hash(password, 12) } : {})
    }
  })
  console.log(`✓ super admin ${email}`)
}

/** Optional sample users + 7 days of telemetry so the dashboard has data (SEED_DEMO_DATA=true). */
async function seedDemoData(): Promise<void> {
  if (process.env.SEED_DEMO_DATA !== 'true') return
  const demoPassword = await bcrypt.hash('voxdev-demo-123', 10)
  const demoUsers = [
    { email: 'aarav@voxdev.dev', name: 'Aarav Sharma', planTier: 'PRO' as const },
    { email: 'diya@voxdev.dev', name: 'Diya Patel', planTier: 'FREE' as const },
    { email: 'kabir@voxdev.dev', name: 'Kabir Reddy', planTier: 'TEAM' as const },
    { email: 'meera@voxdev.dev', name: 'Meera Iyer', planTier: 'FREE' as const },
    { email: 'rohan@voxdev.dev', name: 'Rohan Verma', planTier: 'PRO' as const }
  ]
  const users = []
  for (const u of demoUsers) {
    users.push(
      await prisma.user.upsert({
        where: { email: u.email },
        create: { ...u, passwordHash: demoPassword, lastActiveAt: new Date() },
        update: {}
      })
    )
  }

  const already = await prisma.usageLog.count({ where: { userId: { in: users.map((u) => u.id) } } })
  if (already > 0) {
    console.log('✓ demo data (already present)')
    return
  }

  const models = await prisma.aiModel.findMany()
  const features: FeatureType[] = ['CHAT', 'CHAT', 'CHAT', 'AGENT_EDIT', 'VOICE_STT', 'VOICE_TTS']
  const rows = []
  const now = Date.now()
  for (let i = 0; i < 600; i++) {
    const user = users[i % users.length]
    const featureType = features[Math.floor(Math.random() * features.length)]
    const isVoice = featureType === 'VOICE_STT' || featureType === 'VOICE_TTS'
    const model = isVoice ? null : models[Math.floor(Math.random() * models.length)]
    const roll = Math.random()
    const status: UsageStatus = roll < 0.05 ? 'ERROR' : roll < 0.09 ? 'RATE_LIMITED' : 'SUCCESS'
    const tokensIn = model && status === 'SUCCESS' ? 400 + Math.floor(Math.random() * 6000) : 0
    const tokensOut = model && status === 'SUCCESS' ? 150 + Math.floor(Math.random() * 2000) : 0
    const audioSeconds = isVoice && status === 'SUCCESS' ? 3 + Math.random() * 25 : 0
    const cost = model
      ? (tokensIn * model.inputCostPer1M + tokensOut * model.outputCostPer1M) / 1_000_000
      : featureType === 'VOICE_TTS'
        ? (audioSeconds / 60) * DEFAULT_VOICE_CONFIG.ttsCostPerMinuteUsd
        : (audioSeconds / 60) * DEFAULT_VOICE_CONFIG.sttCostPerMinuteUsd
    rows.push({
      userId: user.id,
      featureType,
      modelSlug: model?.slug ?? null,
      isProModel: model?.minPlan === 'PRO',
      tokensIn,
      tokensOut,
      audioSeconds,
      estimatedCostUsd: cost,
      latencyMs: 300 + Math.floor(Math.random() * 4000),
      status,
      errorMessage: status === 'ERROR' ? 'Upstream provider returned 503' : null,
      createdAt: new Date(now - Math.random() * 7 * 24 * 3600 * 1000)
    })
  }
  await prisma.usageLog.createMany({ data: rows })
  console.log(`✓ demo data (${users.length} users, ${rows.length} usage logs)`)
}

async function main(): Promise<void> {
  await seedPlans()
  await seedModels()
  await seedVoice()
  await seedSystem()
  await seedSuperAdmin()
  await seedDemoData()
}

main()
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(() => prisma.$disconnect())
