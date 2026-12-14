/**
 * Prove IDE center becomes content-ready for Main.java (not stuck blank/Opening…).
 */
import http from 'node:http'
import { writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'

const CDP_PORT = Number(process.env.CDP_PORT || 9222)
const WORKSPACE = 'C:\\Projects\\inventory-management'
const OUT = join(process.cwd(), 'artifacts', 'editor-content-proof.png')
const MAIN = join(WORKSPACE, 'Main.java')
const IDE_URL =
  'http://localhost:5173/?view=ide&folder=' +
  encodeURIComponent('inventory-management') +
  '&path=' +
  encodeURIComponent(WORKSPACE)

mkdirSync(WORKSPACE, { recursive: true })
if (!existsSync(MAIN)) {
  writeFileSync(
    MAIN,
    'public class Main {\n  public static void main(String[] args) {\n    System.out.println("hello");\n  }\n}\n',
    'utf8'
  )
}

function getJson(url) {
  return new Promise((resolve, reject) => {
    http
      .get(url, (res) => {
        let body = ''
        res.setEncoding('utf8')
        res.on('data', (c) => (body += c))
        res.on('end', () => resolve(JSON.parse(body)))
      })
      .on('error', reject)
  })
}

async function rawData(data) {
  if (typeof data === 'string') return data
  if (Buffer.isBuffer(data)) return data.toString('utf8')
  if (typeof data?.text === 'function') return await data.text()
  return String(data)
}

function connectCdp(wsUrl) {
  const ws = new WebSocket(wsUrl)
  let nextId = 1
  const pending = new Map()
  const ready = new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true })
    ws.addEventListener('error', reject, { once: true })
  })
  ws.addEventListener('message', async (event) => {
    const text = await rawData(event.data)
    let msg
    try {
      msg = JSON.parse(text)
    } catch {
      return
    }
    if (msg.id != null && pending.has(msg.id)) {
      const { resolve, reject, timer } = pending.get(msg.id)
      pending.delete(msg.id)
      clearTimeout(timer)
      if (msg.error) reject(new Error(JSON.stringify(msg.error)))
      else resolve(msg.result)
    }
  })
  async function send(method, params = {}, timeoutMs = 12000) {
    await ready
    const mid = nextId++
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(mid)
        reject(new Error(`CDP timeout ${method}`))
      }, timeoutMs)
      pending.set(mid, { resolve, reject, timer })
      ws.send(JSON.stringify({ id: mid, method, params }))
    })
  }
  return { ws, send, ready }
}

async function waitFor(predicate, label, timeoutMs = 90000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    const targets = await getJson(`http://127.0.0.1:${CDP_PORT}/json/list`)
    const hit = predicate(targets)
    if (hit) return hit
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error(`timeout waiting for ${label}`)
}

const t0 = Date.now()
let targets = await getJson(`http://127.0.0.1:${CDP_PORT}/json/list`)
let page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl)
if (!page) {
  console.error('prove-editor-content:fail no page')
  process.exit(1)
}

const nav = connectCdp(page.webSocketDebuggerUrl)
await nav.ready
await nav.send('Page.enable')
await nav.send('Page.navigate', { url: IDE_URL })
nav.ws.close()

const idePage = await waitFor(
  (list) =>
    list.find((t) => t.type === 'page' && /view=ide/i.test(t.url || '') && t.webSocketDebuggerUrl),
  'ide'
)
await waitFor(
  (list) => list.find((t) => /folder=/i.test(t.url || '') && /127\.0\.0\.1/i.test(t.url || '')),
  'workbench',
  120000
)

const parent = connectCdp(idePage.webSocketDebuggerUrl)
await parent.ready
await parent.send('Runtime.enable')
await parent.send('Page.enable')

let host = null
for (let i = 0; i < 80; i++) {
  try {
    const r = await parent.send('Runtime.evaluate', {
      returnByValue: true,
      expression: `({
        ready: document.querySelector('.iwp-workbench-embed')?.getAttribute('data-content-ready'),
        banner: document.querySelector('.iwp-workbench-open-banner')?.textContent || '',
        preparing: (document.querySelector('.iwp-workbench-status')?.textContent || '').slice(0, 80),
        hasWebview: !!document.querySelector('webview'),
        hasFallback: !!document.querySelector('.iwp-monaco-fallback'),
        fallbackLines: Array.from(document.querySelectorAll('.iwp-monaco-fallback .view-line')).map((n) => n.textContent||'').join('\\n').slice(0, 200),
        preload: (document.querySelector('.iwp-monaco-preload')?.textContent || '').slice(0, 200),
        loadingText: !!Array.from(document.querySelectorAll('*')).find((n) => /Loading editor/i.test(n.textContent||'') && n.children.length === 0)
      })`
    })
    host = r?.result?.value
  } catch (err) {
    host = { error: String(err.message || err) }
  }
  if (i % 10 === 0) console.log('prove-editor-content:tick', { i, host, ms: Date.now() - t0 })
  // Visible content = Full engine ready OR host Monaco/preload painted text (never blank).
  const painted =
    host?.ready === '1' ||
    (host?.hasFallback && (host?.fallbackLines?.trim() || host?.preload?.trim()))
  if (painted && !host?.loadingText) break
  if (i === 5) {
    try {
      await parent.send('Runtime.evaluate', {
        expression: `(() => {
          const row = Array.from(document.querySelectorAll('.iwp-tree-row')).find((n) => /Main\\.java|index\\.js/.test(n.textContent||''));
          row && row.click();
          true
        })()`
      })
    } catch {
      /* ignore */
    }
  }
  await new Promise((r) => setTimeout(r, 400))
}

const ms = Date.now() - t0
const shot = await parent.send('Page.captureScreenshot', { format: 'png' })
mkdirSync(join(process.cwd(), 'artifacts'), { recursive: true })
writeFileSync(OUT, Buffer.from(shot.data, 'base64'))
parent.ws.close()

const ok =
  host?.ready === '1' ||
  !!(host?.hasFallback && (host?.fallbackLines?.trim() || host?.preload?.trim()))
console.log('prove-editor-content:result', { ms, ok, host, screenshot: OUT })
if (!ok) {
  console.error('prove-editor-content:fail still blank/opening')
  process.exit(1)
}
console.log(
  'prove-editor-content:ok visible via',
  host?.ready === '1' ? 'workbench' : host?.fallbackLines?.trim() ? 'monaco-fallback' : 'monaco-preload',
  'in',
  ms,
  'ms'
)
process.exit(0)
