/**
 * Smoke: resolve portable code-server and boot HTTP briefly.
 * Prefer LOCALAPPDATA cache written by VOXDEV first-run download.
 */
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import http from 'node:http'

const VERSION = '4.150.0'
const packageRoot = join(
  process.env.LOCALAPPDATA || '',
  'voxdev-ai',
  'code-server',
  `v${VERSION}`,
  `code-server-${VERSION}-windows-amd64`
)
const nodeBin = join(packageRoot, 'lib', 'node.exe')

if (!existsSync(nodeBin)) {
  console.error(
    'smoke-code-server:fail missing portable binary. Open IDE once to download, or extract windows amd64 release under %LOCALAPPDATA%\\voxdev-ai\\code-server\\'
  )
  process.exit(1)
}

function freePort() {
  return new Promise((resolve, reject) => {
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
}

function waitHttp(url, ms = 30000) {
  const start = Date.now()
  return new Promise((resolve, reject) => {
    const tick = () => {
      http
        .get(url, (res) => {
          res.resume()
          if (res.statusCode && res.statusCode < 500) resolve()
          else if (Date.now() - start > ms) reject(new Error('timeout'))
          else setTimeout(tick, 300)
        })
        .on('error', () => {
          if (Date.now() - start > ms) reject(new Error('timeout'))
          else setTimeout(tick, 300)
        })
    }
    tick()
  })
}

const port = await freePort()
const child = spawn(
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
  { windowsHide: true }
)

try {
  await waitHttp(`http://127.0.0.1:${port}/`)
  console.log(`smoke-code-server:ok ${nodeBin} http://127.0.0.1:${port}/`)
  process.exitCode = 0
} catch (error) {
  console.error('smoke-code-server:fail', error)
  process.exitCode = 1
} finally {
  child.kill()
}
