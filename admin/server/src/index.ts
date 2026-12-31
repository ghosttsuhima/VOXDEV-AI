import { createApp } from './app'
import { env } from './config/env'
import { prisma } from './lib/prisma'
import { getSystemSetting, getVoiceConfig } from './services/settings'

async function main(): Promise<void> {
  await prisma.$connect()
  // Recreate singleton rows if someone wiped them, so admin GETs never 404.
  await Promise.all([getSystemSetting(), getVoiceConfig()])

  const app = createApp()
  const server = app.listen(env.PORT, env.HOST, () => {
    console.log(`[voxdev-control-plane] listening on http://${env.HOST}:${env.PORT} (${env.NODE_ENV})`)
  })

  const shutdown = (signal: string): void => {
    console.log(`[voxdev-control-plane] ${signal} received, shutting down`)
    server.close(() => {
      void prisma.$disconnect().finally(() => process.exit(0))
    })
    setTimeout(() => process.exit(1), 10_000).unref()
  }
  process.on('SIGINT', () => shutdown('SIGINT'))
  process.on('SIGTERM', () => shutdown('SIGTERM'))
}

main().catch(async (error) => {
  console.error('[voxdev-control-plane] failed to start', error)
  await prisma.$disconnect().catch(() => undefined)
  process.exit(1)
})
