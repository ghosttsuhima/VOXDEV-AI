/**
 * Live proof: Electron CDP (:9222) must show workbench iframe with folder content.
 * No Monaco. Screenshot written to artifacts/live-ide-proof.png
 */
import http from 'node:http'
import { writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

const CDP_PORT = Number(process.env.CDP_PORT || 9222)
const OUT_DIR = join(process.cwd(), 'artifacts')
const SCREENSHOT = join(OUT_DIR, 'live-ide-proof.png')

function getJson(url) {
  return new Promise((resolve, reject) => {
    http
      .get(url, (res) => {
        let body = ''
        res.setEncoding('utf8')
        res.on('data', (c) => (body += c))
        res.on('end', () => {
          try {
            resolve(JSON.parse(body))
          } catch (err) {
            reject(err)
          }
        })
      })
      .on('error', reject)
  })
}

async function rawData(data) {
  if (typeof data === 'string') return data
  if (Buffer.isBuffer(data)) return data.toString('utf8')
  if (data instanceof ArrayBuffer) return Buffer.from(data).toString('utf8')
  if (typeof data?.text === 'function') return await data.text()
  if (data?.arrayBuffer) return Buffer.from(await data.arrayBuffer()).toString('utf8')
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
    const id = nextId++
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id)
        reject(new Error(`CDP timeout ${method}`))
      }, timeoutMs)
      pending.set(id, { resolve, reject, timer })
      ws.send(JSON.stringify({ id, method, params }))
    })
  }

  return { ws, send, ready }
}

const targets = await getJson(`http://127.0.0.1:${CDP_PORT}/json/list`)
const idePage = targets.find(
  (t) => t.type === 'page' && /view=ide/i.test(t.url || '') && t.webSocketDebuggerUrl
)
const workbenchFrame = targets.find(
  (t) =>
    t.type === 'iframe' &&
    /127\.0\.0\.1/i.test(t.url || '') &&
    /inventory-management/i.test(t.url || '') &&
    t.webSocketDebuggerUrl
)
const monacoPage = targets.find(
  (t) => /monaco/i.test(t.title || '') || /monaco-editor/i.test(t.url || '')
)

console.log('prove-live-ide:summary', {
  idePage: idePage ? idePage.url : null,
  workbenchFrame: workbenchFrame ? workbenchFrame.url : null,
  monacoPage: monacoPage ? monacoPage.url : null,
  targetCount: targets.length
})

if (!idePage) {
  console.error('prove-live-ide:fail no IDE page with view=ide')
  process.exit(1)
}
if (!workbenchFrame) {
  console.error('prove-live-ide:fail no workbench iframe target (CSP still blocking?)')
  process.exit(1)
}
if (monacoPage) {
  console.error('prove-live-ide:fail Monaco target still present')
  process.exit(1)
}

// Probe iframe document text via its own CDP session.
const frameCdp = connectCdp(workbenchFrame.webSocketDebuggerUrl)
await frameCdp.ready
await frameCdp.send('Runtime.enable')
const frameEval = await frameCdp.send('Runtime.evaluate', {
  expression: `(() => {
    const text = (document.body && document.body.innerText || '').replace(/\\s+/g, ' ').trim();
    const hasWorkbench = !!(document.querySelector('.monaco-workbench, .workbench, [class*="workbench"]'));
    const title = document.title || '';
    return { title, textLen: text.length, snippet: text.slice(0, 240), hasWorkbench };
  })()`,
  returnByValue: true
})
const frameProbe = frameEval?.result?.value
console.log('prove-live-ide:frame', frameProbe)
frameCdp.ws.close()

// Parent page: confirm no Monaco host + capture screenshot.
const pageCdp = connectCdp(idePage.webSocketDebuggerUrl)
await pageCdp.ready
await pageCdp.send('Page.enable')
await pageCdp.send('Runtime.enable')
const parentEval = await pageCdp.send('Runtime.evaluate', {
  expression: `(() => {
    return {
      hasMonacoHost: !!document.querySelector('.iwp-monaco-host, .monaco-editor'),
      hasToggle: Array.from(document.querySelectorAll('.iwp-engine-bar button')).some(b => /monaco/i.test(b.textContent||'')),
      hasFrame: !!document.querySelector('.iwp-workbench-frame'),
      frameSrc: document.querySelector('.iwp-workbench-frame')?.getAttribute('src') || '',
      err: document.querySelector('.iwp-workbench-status__error')?.textContent?.trim() || ''
    };
  })()`,
  returnByValue: true
})
const parentProbe = parentEval?.result?.value
console.log('prove-live-ide:parent', parentProbe)

const shot = await pageCdp.send('Page.captureScreenshot', { format: 'png' })
mkdirSync(OUT_DIR, { recursive: true })
writeFileSync(SCREENSHOT, Buffer.from(shot.data, 'base64'))
console.log('prove-live-ide:screenshot', SCREENSHOT)
pageCdp.ws.close()

const ok =
  parentProbe &&
  !parentProbe.hasMonacoHost &&
  !parentProbe.hasToggle &&
  parentProbe.hasFrame &&
  /127\.0\.0\.1/.test(parentProbe.frameSrc) &&
  !/CSP|blocked/i.test(parentProbe.err || '') &&
  frameProbe &&
  (frameProbe.textLen > 20 || frameProbe.hasWorkbench)

if (!ok) {
  console.error('prove-live-ide:fail criteria not met')
  process.exit(1)
}

console.log('prove-live-ide:ok full editor engine live; Monaco removed')
process.exit(0)
