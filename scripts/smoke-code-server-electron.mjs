/**
 * Smoke under Electron's Node (same spawn rules as the IDE main process).
 * Usage: npx electron scripts/smoke-code-server-electron.mjs
 */
import { app } from 'electron'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import http from 'node:http'

const VERSION = '4.150.0'

app.whenReady().then(async () => {
  const packageRoot = join(
    process.env.LOCALAPPDATA || '',
    'voxdev-ai',
    'code-server',
    `v${VERSION}`,
    `code-server-${VERSION}-windows-amd64`
  )
  const nodeBin = join(packageRoot, 'lib', 'node.exe')
  if (!existsSync(nodeBin)) {
    console.error('smoke-electron:fail missing', nodeBin)
    app.exit(1)
    return
  }

  const port = await new Promise((resolve, reject) => {
    const server = createServer()
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address()
      server.close(() => {
        if (addr && typeof addr === 'object') resolve(addr.port)
        else reject(new Error('no port'))
      })
    })
    server.on('error', reject)
  })

  let child
  try {
    child = spawn(
      nodeBin,
      [
        packageRoot,
        '--auth',
        'none',
        '--bind-addr',
        `127.0.0.1:${port}`,
        '--disable-telemetry',
        '--disable-update-check',
        '--ignore-last-opened',
        process.cwd()
      ],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }
    )
  } catch (error) {
    console.error('smoke-electron:fail sync-spawn', error)
    app.exit(1)
    return
  }

  child.on('error', (error) => {
    console.error('smoke-electron:fail async-spawn', error)
    app.exit(1)
  })

  const url = `http://127.0.0.1:${port}/`
  const started = Date.now()
  const ok = await new Promise((resolve) => {
    const tick = () => {
      http
        .get(url, (res) => {
          res.resume()
          if (res.statusCode && res.statusCode < 500) resolve(true)
          else if (Date.now() - started > 30000) resolve(false)
          else setTimeout(tick, 300)
        })
        .on('error', () => {
          if (Date.now() - started > 30000) resolve(false)
          else setTimeout(tick, 300)
        })
    }
    tick()
  })

  try {
    child.kill()
  } catch {
    /* ignore */
  }

  if (!ok) {
    console.error('smoke-electron:fail http')
    app.exit(1)
    return
  }

  console.log(`smoke-electron:ok ${nodeBin} ${url}`)
  app.exit(0)
})
