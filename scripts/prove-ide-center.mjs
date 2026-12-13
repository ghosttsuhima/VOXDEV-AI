/**
 * Prove: inventory-management exists (or is created) and workbench HTML serves for it.
 */
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import http from 'node:http'

const VERSION = '4.150.0'
const workspace = 'C:\\Projects\\inventory-management'
if (!existsSync(workspace)) {
  mkdirSync(workspace, { recursive: true })
  writeFileSync(join(workspace, 'README.md'), '# inventory-management\n')
}

const packageRoot = join(
  process.env.LOCALAPPDATA || '',
  'voxdev-ai',
  'code-server',
  `v${VERSION}`,
  `code-server-${VERSION}-windows-amd64`
)
const nodeBin = join(packageRoot, 'lib', 'node.exe')
if (!existsSync(nodeBin)) {
  console.error('prove-ide-center:fail missing engine binary')
  process.exit(1)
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
    '--disable-getting-started-override',
    '--ignore-last-opened',
    '--app-name',
    'VOXDEV AI',
    workspace
  ],
  { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }
)

const base = `http://127.0.0.1:${port}/`
await new Promise((resolve, reject) => {
  const start = Date.now()
  const tick = () => {
    http
      .get(base, (res) => {
        res.resume()
        if (res.statusCode && res.statusCode < 500) resolve()
        else if (Date.now() - start > 30000) reject(new Error('timeout'))
        else setTimeout(tick, 250)
      })
      .on('error', () => {
        if (Date.now() - start > 30000) reject(new Error('timeout'))
        else setTimeout(tick, 250)
      })
  }
  tick()
})

function fetchFollow(url, n = 0) {
  return new Promise((resolve, reject) => {
    http
      .get(url, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && n < 5) {
          const next = new URL(res.headers.location, url).toString()
          res.resume()
          fetchFollow(next, n + 1).then(resolve, reject)
          return
        }
        let body = ''
        res.setEncoding('utf8')
        res.on('data', (c) => (body += c))
        res.on('end', () => resolve({ status: res.statusCode, body, url }))
      })
      .on('error', reject)
  })
}

const page = await fetchFollow(`${base}?folder=${encodeURIComponent(workspace)}`)
child.kill()

const hits = ['workbench', 'vscode-workbench', 'monaco'].filter((m) =>
  page.body.toLowerCase().includes(m)
)
if (!hits.length) {
  console.error('prove-ide-center:fail', page.body.slice(0, 200))
  process.exit(1)
}

console.log(
  `prove-ide-center:ok workspace=${workspace} exists=true port=${port} markers=${hits.join(',')} bytes=${page.body.length}`
)
