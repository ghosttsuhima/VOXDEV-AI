/**
 * Prove portable code-server serves the VS Code workbench (not classic shell).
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
  console.error('prove-workbench:fail missing binary')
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
    '--ignore-last-opened',
    'C:\\Projects\\VOXDEV-AI'
  ],
  { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }
)

const url = `http://127.0.0.1:${port}/`
const started = Date.now()
await new Promise((resolve, reject) => {
  const tick = () => {
    http
      .get(url, (res) => {
        res.resume()
        if (res.statusCode && res.statusCode < 500) resolve()
        else if (Date.now() - started > 30000) reject(new Error('timeout'))
        else setTimeout(tick, 300)
      })
      .on('error', () => {
        if (Date.now() - started > 30000) reject(new Error('timeout'))
        else setTimeout(tick, 300)
      })
  }
  tick()
})

function fetchText(target, redirects = 0) {
  return new Promise((resolve, reject) => {
    http
      .get(target, (res) => {
        if (
          res.statusCode &&
          res.statusCode >= 300 &&
          res.statusCode < 400 &&
          res.headers.location &&
          redirects < 5
        ) {
          const next = new URL(res.headers.location, target).toString()
          res.resume()
          fetchText(next, redirects + 1).then(resolve, reject)
          return
        }
        let body = ''
        res.setEncoding('utf8')
        res.on('data', (chunk) => {
          body += chunk
        })
        res.on('end', () => resolve({ status: res.statusCode, body, finalUrl: target }))
      })
      .on('error', reject)
  })
}

const page = await fetchText(url)
child.kill()

const html = page.body
const markers = ['workbench', 'vscode', 'monaco', 'nlsBaseUrl', 'vscode-workbench']
const hits = markers.filter((m) => html.toLowerCase().includes(m.toLowerCase()))
const redirected = /folder=/i.test(page.finalUrl) || /Redirecting to/i.test(html)
if (hits.length === 0 && !redirected) {
  console.error('prove-workbench:fail no workbench markers', html.slice(0, 300))
  process.exit(1)
}

console.log(
  `prove-workbench:ok port=${port} status=${page.status} final=${page.finalUrl} markers=${hits.join(',') || 'redirect'} bytes=${html.length} spawn=node.exe`
)
