/**
 * Prove Explorer → engine open for both README.md and index.js (fast, warm workbench).
 */
import http from 'node:http'
import { writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

const CDP_PORT = Number(process.env.CDP_PORT || 9222)
const OUT = join(process.cwd(), 'artifacts', 'both-files-proof.png')
const IDE_URL =
  'http://localhost:5173/?view=ide&folder=' +
  encodeURIComponent('inventory-management') +
  '&path=' +
  encodeURIComponent('C:\\Projects\\inventory-management')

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
  async function send(method, params = {}, timeoutMs = 45000) {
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

async function waitFor(predicate, label, timeoutMs = 60000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    const targets = await getJson(`http://127.0.0.1:${CDP_PORT}/json/list`)
    const hit = predicate(targets)
    if (hit) return hit
    await new Promise((r) => setTimeout(r, 700))
  }
  throw new Error(`timeout waiting for ${label}`)
}

function guestTarget(list) {
  return list.find(
    (t) =>
      t.webSocketDebuggerUrl &&
      /127\.0\.0\.1(?::\d+)?\//i.test(t.url || '') &&
      /folder=/i.test(t.url || '') &&
      !/localhost:5173/i.test(t.url || '') &&
      !/devtools/i.test(t.url || '')
  )
}

async function probeGuest() {
  const targets = await getJson(`http://127.0.0.1:${CDP_PORT}/json/list`)
  const wb = guestTarget(targets) || (await waitFor(guestTarget, 'workbench'))
  const cdp = connectCdp(wb.webSocketDebuggerUrl)
  await cdp.ready
  await cdp.send('Runtime.enable')
  const r = await cdp.send('Runtime.evaluate', {
    returnByValue: true,
    expression: `(() => {
      const tabs = Array.from(document.querySelectorAll('.tab')).map((t) => (t.textContent || '').trim());
      const active = (document.querySelector('.tab.active')?.textContent || '').trim();
      const lines = Array.from(document.querySelectorAll('.view-line')).map((n) => n.textContent || '').join('\\n').trim();
      const body = (document.body?.innerText || '').trim();
      return {
        title: document.title,
        tabs,
        active,
        lines: lines.slice(0, 220),
        body: body.slice(0, 220),
        vw: innerWidth,
        hasOpenHelper: typeof window.__voxdevOpenFile === 'function'
      };
    })()`
  })
  cdp.ws.close()
  return r?.result?.value
}

async function waitGuest(predicate, label, timeoutMs = 12000) {
  const start = Date.now()
  let last = null
  while (Date.now() - start < timeoutMs) {
    last = await probeGuest()
    if (predicate(last)) return last
    await new Promise((r) => setTimeout(r, 200))
  }
  return last
}

async function clickExplorerFile(parentCdp, name) {
  const t0 = Date.now()
  const result = await parentCdp.send('Runtime.evaluate', {
    awaitPromise: true,
    returnByValue: true,
    expression: `(async () => {
      const rows = Array.from(document.querySelectorAll('.iwp-tree-row, button.iwp-tree-row, [class*="tree-row"]'));
      const hit = rows.find((n) => {
        const t = (n.textContent || '').trim();
        return t === ${JSON.stringify(name)} || t.endsWith(${JSON.stringify(name)});
      });
      if (!hit) {
        return { ok: false, labels: rows.map((n) => (n.textContent || '').trim()).slice(0, 20) };
      }
      hit.click();
      return { ok: true, label: (hit.textContent || '').trim() };
    })()`
  })
  return { ...(result?.result?.value || {}), clickMs: Date.now() - t0 }
}

let targets = await getJson(`http://127.0.0.1:${CDP_PORT}/json/list`)
let page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl)
if (!page) {
  console.error('prove-both-files:fail no page')
  process.exit(1)
}

console.log('prove-both-files:navigating', IDE_URL)
const nav = connectCdp(page.webSocketDebuggerUrl)
await nav.ready
await nav.send('Page.enable')
await nav.send('Page.navigate', { url: IDE_URL })
nav.ws.close()

const idePage = await waitFor(
  (list) => list.find((t) => t.type === 'page' && /view=ide/i.test(t.url || '') && t.webSocketDebuggerUrl),
  'ide'
)
await waitFor(guestTarget, 'workbench')

const parent = connectCdp(idePage.webSocketDebuggerUrl)
await parent.ready
await parent.send('Runtime.enable')
await parent.send('Page.enable')

for (let i = 0; i < 20; i++) {
  const z = await parent.send('Runtime.evaluate', {
    returnByValue: true,
    expression: `(() => {
      const wv = document.querySelector('webview');
      if (!wv) return null;
      try { wv.setZoomFactor(1); wv.setZoomLevel(0); } catch (_) {}
      return wv.getZoomFactor?.();
    })()`
  })
  if (z?.result?.value === 1) break
  await new Promise((r) => setTimeout(r, 300))
}

for (let i = 0; i < 40; i++) {
  const ready = await parent.send('Runtime.evaluate', {
    returnByValue: true,
    expression: `Array.from(document.querySelectorAll('.iwp-tree-row')).some((n) => /README\\.md|index\\.js/i.test(n.textContent||''))`
  })
  if (ready?.result?.value) break
  await new Promise((r) => setTimeout(r, 400))
}

// Wait until guest has an editor surface
await waitGuest((g) => g && (g.tabs?.length > 0 || g.hasEditor || /inventory|index/i.test(g.title || '')), 'guest-ready', 30000)
await new Promise((r) => setTimeout(r, 800))

const timings = {}

const tIndex = Date.now()
const clickIndex = await clickExplorerFile(parent, 'index.js')
console.log('prove-both-files:click index.js', clickIndex)
const afterIndex = await waitGuest(
  (g) => /index\.js/i.test(g?.active || '') && /console\.log/i.test(g?.lines || g?.body || ''),
  'index.js',
  10000
)
timings.indexMs = Date.now() - tIndex
console.log('prove-both-files:after index.js', afterIndex, timings.indexMs + 'ms')

const tReadme = Date.now()
const clickReadme = await clickExplorerFile(parent, 'README.md')
console.log('prove-both-files:click README.md', clickReadme)
const afterReadme = await waitGuest(
  (g) =>
    /README\.md/i.test(g?.active || '') &&
    (/inventory-management/i.test(g?.lines || '') || /inventory-management/i.test(g?.body || '')),
  'README.md',
  10000
)
timings.readmeMs = Date.now() - tReadme
console.log('prove-both-files:after README.md', afterReadme, timings.readmeMs + 'ms')

const tIndex2 = Date.now()
const clickIndex2 = await clickExplorerFile(parent, 'index.js')
console.log('prove-both-files:click index.js again', clickIndex2)
const afterIndex2 = await waitGuest(
  (g) => /index\.js/i.test(g?.active || '') && /console\.log/i.test(g?.lines || g?.body || ''),
  'index.js again',
  10000
)
timings.index2Ms = Date.now() - tIndex2
console.log('prove-both-files:after index.js again', afterIndex2, timings.index2Ms + 'ms')

const shot = await parent.send('Page.captureScreenshot', { format: 'png' })
mkdirSync(join(process.cwd(), 'artifacts'), { recursive: true })
writeFileSync(OUT, Buffer.from(shot.data, 'base64'))
console.log('prove-both-files:screenshot', OUT)
console.log('prove-both-files:timings', timings)
parent.ws.close()

const indexOk =
  clickIndex?.ok &&
  (/index\.js/i.test(afterIndex?.active || '') || /index\.js/i.test((afterIndex?.tabs || []).join(' '))) &&
  /console\.log\(['"]hello['"]\)/i.test(afterIndex?.lines || afterIndex?.body || '')

const readmeOk =
  clickReadme?.ok &&
  (/README\.md/i.test(afterReadme?.active || '') || /README\.md/i.test((afterReadme?.tabs || []).join(' '))) &&
  /inventory-management/i.test(afterReadme?.lines || afterReadme?.body || '')

const switchBackOk =
  clickIndex2?.ok &&
  (/index\.js/i.test(afterIndex2?.active || '') || /index\.js/i.test((afterIndex2?.tabs || []).join(' '))) &&
  /console\.log\(['"]hello['"]\)/i.test(afterIndex2?.lines || afterIndex2?.body || '')

const fastEnough = timings.readmeMs < 3500 && timings.index2Ms < 2500

const ok = indexOk && readmeOk && switchBackOk
if (!ok) {
  console.error('prove-both-files:fail', {
    indexOk,
    readmeOk,
    switchBackOk,
    fastEnough,
    timings,
    afterIndex,
    afterReadme,
    afterIndex2
  })
  process.exit(1)
}

console.log(
  'prove-both-files:ok README.md and index.js both open from Explorer',
  { timings, fastEnough, hasOpenHelper: afterIndex2?.hasOpenHelper }
)
process.exit(0)
