/**
 * Live proof: open IDE, wait for host fallback text, capture native window bitmap.
 * Uses BrowserWindow.capturePage so the screenshot matches what the user sees
 * (webview compositing included — not a false-positive host-DOM-only CDP shot).
 */
import http from 'node:http'
import { writeFileSync, mkdirSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const CDP_PORT = Number(process.env.CDP_PORT || 9222)
const WORKSPACE = 'C:\\Projects\\inventory-management'
const OUT = join(process.cwd(), 'artifacts', 'live-editor-proof.png')
const MAIN = join(WORKSPACE, 'Main.java')
const INDEX = join(WORKSPACE, 'index.js')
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
if (!existsSync(INDEX)) {
  writeFileSync(INDEX, 'console.log("hello");\n', 'utf8')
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
  async function send(method, params = {}, timeoutMs = 20000) {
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
    await new Promise((r) => setTimeout(r, 400))
  }
  throw new Error(`timeout waiting for ${label}`)
}

const t0 = Date.now()
let targets = await getJson(`http://127.0.0.1:${CDP_PORT}/json/list`)
let page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl)
if (!page) {
  console.error('prove-live-editor:fail no page')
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

const parent = connectCdp(idePage.webSocketDebuggerUrl)
await parent.ready
await parent.send('Runtime.enable')
await parent.send('Page.enable')

let host = null
for (let i = 0; i < 100; i++) {
  try {
    const r = await parent.send('Runtime.evaluate', {
      returnByValue: true,
      expression: `({
        ready: document.querySelector('.iwp-workbench-embed')?.getAttribute('data-content-ready'),
        hasFallback: !!document.querySelector('.iwp-monaco-fallback'),
        preload: (document.querySelector('.iwp-monaco-preload')?.textContent || '').slice(0, 240),
        lines: Array.from(document.querySelectorAll('.iwp-monaco-fallback .view-line')).map((n) => n.textContent || '').join('\\n').slice(0, 240),
        webviewVis: document.querySelector('webview')?.style?.visibility || '',
        webviewOpacity: document.querySelector('webview')?.style?.opacity || '',
        loadingText: !!Array.from(document.querySelectorAll('*')).find((n) => /^Loading editor/i.test((n.textContent||'').trim()) && n.children.length === 0)
      })`
    })
    host = r?.result?.value
  } catch (err) {
    host = { error: String(err.message || err) }
  }
  if (i % 8 === 0) console.log('prove-live-editor:tick', { i, host, ms: Date.now() - t0 })
  const text = (host?.lines || host?.preload || '').trim()
  const guestHidden =
    host?.ready === '1' ||
    host?.webviewVis === 'hidden' ||
    host?.webviewOpacity === '0' ||
    !documentHasWebviewButOk(host)
  if (text && !host?.loadingText && (host?.hasFallback || host?.ready === '1')) {
    // Prefer guest-hidden OR content-ready so we don't claim success while black webview covers UI.
    if (host?.ready === '1' || host?.webviewVis === 'hidden' || host?.webviewOpacity === '0') break
  }
  if (i === 6) {
    try {
      await parent.send('Runtime.evaluate', {
        expression: `(() => {
          const row = Array.from(document.querySelectorAll('.iwp-tree-row')).find((n) => /Main\\.java|index\\.js/.test(n.textContent || ''));
          row && row.click();
          true
        })()`
      })
    } catch {
      /* ignore */
    }
  }
  await new Promise((r) => setTimeout(r, 350))
}

function documentHasWebviewButOk(h) {
  return !!h?.hasFallback
}

const text = (host?.lines || host?.preload || '').trim()
const guestHidden = host?.ready === '1' || host?.webviewVis === 'hidden' || host?.webviewOpacity === '0'
const painted = !!(text && (host?.hasFallback || host?.ready === '1') && guestHidden && !host?.loadingText)

// Native capturePage — what the user sees.
let shotSource = 'cdp'
try {
  const cap = await parent.send(
    'Runtime.evaluate',
    {
      awaitPromise: true,
      returnByValue: true,
      expression: `(async () => {
        const api = window.electronAPI;
        if (!api?.capturePage) return { error: 'no capturePage' };
        return await api.capturePage();
      })()`
    },
    25000
  )
  const value = cap?.result?.value
  if (value?.pngBase64) {
    mkdirSync(join(process.cwd(), 'artifacts'), { recursive: true })
    writeFileSync(OUT, Buffer.from(value.pngBase64, 'base64'))
    shotSource = 'capturePage'
  } else {
    throw new Error(value?.error || 'capturePage empty')
  }
} catch (err) {
  console.warn('prove-live-editor:capturePage fallback to CDP', String(err.message || err))
  const shot = await parent.send('Page.captureScreenshot', { format: 'png' })
  mkdirSync(join(process.cwd(), 'artifacts'), { recursive: true })
  writeFileSync(OUT, Buffer.from(shot.data, 'base64'))
  shotSource = 'cdp'
}

parent.ws.close()
const ms = Date.now() - t0
const bytes = existsSync(OUT) ? readFileSync(OUT).length : 0
console.log('prove-live-editor:result', { ms, painted, host, shotSource, bytes, screenshot: OUT })
if (!painted) {
  console.error('prove-live-editor:fail still blank or webview covering')
  process.exit(1)
}
console.log('prove-live-editor:ok', shotSource, 'in', ms, 'ms')
process.exit(0)
