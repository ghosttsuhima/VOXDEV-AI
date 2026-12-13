/**
 * Open run_prove.py and prove: content visible + no stuck "Opening …" banner.
 */
import http from 'node:http'
import { writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'

const CDP_PORT = Number(process.env.CDP_PORT || 9222)
const WORKSPACE = 'C:\\Projects\\inventory-management'
const OUT = join(process.cwd(), 'artifacts', 'no-opening-banner-proof.png')
const TARGET = join(WORKSPACE, 'run_prove.py')
const IDE_URL =
  'http://localhost:5173/?view=ide&folder=' +
  encodeURIComponent('inventory-management') +
  '&path=' +
  encodeURIComponent(WORKSPACE)

mkdirSync(WORKSPACE, { recursive: true })
if (!existsSync(TARGET)) {
  writeFileSync(TARGET, "print('hello from run_prove')\n", 'utf8')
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
const targets = await getJson(`http://127.0.0.1:${CDP_PORT}/json/list`)
const page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl)
if (!page) {
  console.error('prove-no-opening-banner:fail no page')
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

await new Promise((r) => setTimeout(r, 2500))
await parent.send('Runtime.evaluate', {
  expression: `(() => {
    const row = Array.from(document.querySelectorAll('.iwp-tree-row')).find((n) =>
      /run_prove\\.py/.test(n.textContent || '')
    )
    if (row) row.click()
    return !!row
  })()`
})

let host = null
for (let i = 0; i < 30; i++) {
  const r = await parent.send('Runtime.evaluate', {
    returnByValue: true,
    expression: `({
      banner: document.querySelector('.iwp-workbench-open-banner')?.textContent || '',
      hasBanner: !!document.querySelector('.iwp-workbench-open-banner'),
      preload: (document.querySelector('.iwp-monaco-preload')?.textContent || '').slice(0, 160),
      lines: Array.from(document.querySelectorAll('.iwp-monaco-fallback .view-line'))
        .map((n) => n.textContent || '')
        .join('\\n')
        .slice(0, 160),
      openingAnywhere: !!Array.from(document.querySelectorAll('*')).find(
        (n) => /^Opening\\s+/i.test((n.textContent || '').trim()) && n.children.length === 0
      )
    })`
  })
  host = r?.result?.value
  if (i % 5 === 0) console.log('prove-no-opening-banner:tick', { i, host, ms: Date.now() - t0 })
  const text = (host?.lines || host?.preload || '').trim()
  if (text && !host?.hasBanner && !host?.openingAnywhere) break
  await new Promise((r) => setTimeout(r, 400))
}

let shotSource = 'cdp'
try {
  const cap = await parent.send(
    'Runtime.evaluate',
    {
      awaitPromise: true,
      returnByValue: true,
      expression: `(async () => {
        const api = window.electronAPI
        if (!api?.capturePage) return { error: 'no capturePage' }
        return await api.capturePage()
      })()`
    },
    25000
  )
  if (cap?.result?.value?.pngBase64) {
    mkdirSync(join(process.cwd(), 'artifacts'), { recursive: true })
    writeFileSync(OUT, Buffer.from(cap.result.value.pngBase64, 'base64'))
    shotSource = 'capturePage'
  } else {
    throw new Error(cap?.result?.value?.error || 'empty')
  }
} catch {
  const shot = await parent.send('Page.captureScreenshot', { format: 'png' })
  mkdirSync(join(process.cwd(), 'artifacts'), { recursive: true })
  writeFileSync(OUT, Buffer.from(shot.data, 'base64'))
}

parent.ws.close()
const text = (host?.lines || host?.preload || '').trim()
const ok = !!text && !host?.hasBanner && !host?.openingAnywhere
console.log(
  JSON.stringify({ ok, ms: Date.now() - t0, shotSource, host, screenshot: OUT }, null, 2)
)
if (!ok) {
  console.error('prove-no-opening-banner:fail')
  process.exit(1)
}
console.log('prove-no-opening-banner:ok')
process.exit(0)
