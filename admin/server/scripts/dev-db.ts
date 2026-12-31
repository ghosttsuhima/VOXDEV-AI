import 'dotenv/config'
import { existsSync } from 'fs'
import { join } from 'path'
import EmbeddedPostgres from 'embedded-postgres'

/**
 * Local PostgreSQL without Docker or a system install. Data lives in server/.pgdata.
 * Credentials/port/database are read from DATABASE_URL so Prisma and this script agree.
 */
async function main(): Promise<void> {
  const url = new URL(process.env.DATABASE_URL || '')
  if (!['127.0.0.1', 'localhost'].includes(url.hostname)) {
    throw new Error(`DATABASE_URL host must be local for db:dev (got ${url.hostname})`)
  }
  const user = decodeURIComponent(url.username || 'voxdev')
  const password = decodeURIComponent(url.password || 'voxdev')
  const port = Number(url.port || 5432)
  const database = url.pathname.replace(/^\//, '') || 'voxdev_control_plane'
  const databaseDir = join(__dirname, '..', '.pgdata')

  const pg = new EmbeddedPostgres({
    databaseDir,
    user,
    password,
    port,
    persistent: true,
    // Windows defaults to WIN1252, which cannot store Hindi/Tamil names.
    initdbFlags: ['--encoding=UTF8', '--locale=C']
  })

  if (!existsSync(join(databaseDir, 'PG_VERSION'))) {
    console.log(`[db:dev] initialising cluster in ${databaseDir}`)
    await pg.initialise()
  }
  await pg.start()
  try {
    await pg.createDatabase(database)
    console.log(`[db:dev] created database ${database}`)
  } catch {
    /* already exists */
  }
  console.log(`[db:dev] PostgreSQL ready on 127.0.0.1:${port} (db=${database}). Ctrl+C to stop.`)

  const stop = async (): Promise<void> => {
    console.log('\n[db:dev] stopping…')
    await pg.stop().catch(() => undefined)
    process.exit(0)
  }
  process.on('SIGINT', () => void stop())
  process.on('SIGTERM', () => void stop())
  await new Promise(() => undefined)
}

main().catch((error) => {
  console.error('[db:dev] failed:', error)
  process.exit(1)
})
