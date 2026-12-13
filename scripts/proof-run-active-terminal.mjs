/**
 * Prove Run targets the active/selected terminal tab (2nd tab), not the first.
 */
import http from 'node:http'
import { writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

const CDP_PORT = Number(process.env.CDP_PORT || 9222)
const WORKSPACE = 'C:\\Projects\\inventory-management'
const OUT = join(process.cwd(), 'artifacts', 'run-active-terminal-proof.png')
const IDE_URL =
  'http://localhost:5173/?view=ide&folder=' +
  encodeURIComponent('inventory-management') +
  '&path=' +
  encodeURIComponent(WORKSPACE)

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

async function waitFor(predicate, label, timeoutMs = 90000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    const targets = await getJson(`http://127.0.0.1:${CDP_PORT}/json/list`)
    const hit = predicate(targets)
    if (hit) return hit
    await new Promise((r) => setTimeout(r, 700))
  }
  throw new Error(`timeout waiting for ${label}`)
}

async function evalParent(parent, expression, awaitPromise = false) {
  const r = await parent.send('Runtime.evaluate', {
    returnByValue: true,
    awaitPromise,
    expression
  })
  return r?.result?.value
}

let targets = await getJson(`http://127.0.0.1:${CDP_PORT}/json/list`)
let page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl)
if (!page) {
  console.error('proof-run-active-terminal:fail no page')
  process.exit(1)
}

const nav = connectCdp(page.webSocketDebuggerUrl)
await nav.ready
await nav.send('Page.enable')
await nav.send('Page.navigate', { url: IDE_URL })
nav.ws.close()

const idePage = await waitFor(
  (list) => list.find((t) => t.type === 'page' && /view=ide/i.test(t.url || '') && t.webSocketDebuggerUrl),
  'ide'
)
await waitFor(
  (list) => list.find((t) => /folder=/i.test(t.url || '') && /127\.0\.0\.1/i.test(t.url || '')),
  'workbench'
)

const parent = connectCdp(idePage.webSocketDebuggerUrl)
await parent.ready
await parent.send('Runtime.enable')
await parent.send('Page.enable')

for (let i = 0; i < 50; i++) {
  const ready = await evalParent(parent, `!!document.querySelector('.iwp-run-btn')`)
  if (ready) break
  await new Promise((r) => setTimeout(r, 400))
}

// Open index.js, ensure bottom terminal visible, create a 2nd terminal, select it, Run.
const setup = await evalParent(
  parent,
  `(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    window.__voxdevLastRun = null;
    window.__voxdevTermOut = '';
    const row = Array.from(document.querySelectorAll('.iwp-tree-row')).find((n) =>
      (n.textContent || '').includes('index.js')
    );
    row?.click();
    await sleep(400);
    // Ensure terminal panel
    const termTab = Array.from(document.querySelectorAll('.iwp-bottom-tabs button')).find((b) =>
      /terminal/i.test(b.textContent || '')
    );
    termTab?.click();
    await sleep(200);
    const before = Array.from(document.querySelectorAll('.iwp-terminal-list__row button')).map((b) =>
      (b.textContent || '').trim()
    );
    const addBtn = document.querySelector('.iwp-bottom-actions button[title="New terminal"]');
    if (!addBtn) return { ok: false, reason: 'no-add', before };
    addBtn.click();
    await sleep(600);
    const tabs = Array.from(document.querySelectorAll('.iwp-terminal-list__row')).map((row) => {
      const main = row.querySelector('button:not(.iwp-term-close)');
      return {
        title: (main?.textContent || '').trim(),
        active: main?.classList.contains('is-active') || false,
        key: document.querySelector('.iwp-xterm-pane.is-active')?.getAttribute('data-term-key') || null
      };
    });
    const panes = Array.from(document.querySelectorAll('.iwp-xterm-pane')).map((p) => ({
      key: p.getAttribute('data-term-key'),
      active: p.classList.contains('is-active'),
      visible: getComputedStyle(p).visibility
    }));
    return { ok: true, before, tabs, panes };
  })()`,
  true
)
console.log('proof-run-active-terminal:setup', setup)

const run = await evalParent(
  parent,
  `(async () => {
    window.__voxdevLastRun = null;
    window.__voxdevTermOut = '';
    const activeKey = document.querySelector('.iwp-xterm-pane.is-active')?.getAttribute('data-term-key');
    const btn = document.querySelector('.iwp-run-btn');
    btn?.click();
    return { clicked: !!btn, activeKeyBefore: activeKey };
  })()`,
  true
)
console.log('proof-run-active-terminal:click-run', run)

let last = null
let out = ''
let activeKey = null
for (let i = 0; i < 80; i++) {
  const snap = await evalParent(
    parent,
    `({
      last: window.__voxdevLastRun || null,
      out: (window.__voxdevTermOut || '').slice(-2000),
      activeKey: document.querySelector('.iwp-xterm-pane.is-active')?.getAttribute('data-term-key'),
      panes: Array.from(document.querySelectorAll('.iwp-xterm-pane')).map((p) => ({
        key: p.getAttribute('data-term-key'),
        active: p.classList.contains('is-active'),
        runTarget: p.getAttribute('data-run-target'),
        visibility: getComputedStyle(p).visibility
      }))
    })`
  )
  last = snap?.last
  activeKey = snap?.activeKey
  out = (snap?.out || '').replace(/\x1b\[[0-9;]*m/g, '')
  // Require real program output — not just the Write-Host 'Node.js' banner in the command echo.
  if (last?.command && last?.termKey && /\bhello\b/i.test(out)) {
    console.log('proof-run-active-terminal:snap', { i, last, activeKey, panes: snap.panes })
    break
  }
  await new Promise((r) => setTimeout(r, 250))
}

const shot = await parent.send('Page.captureScreenshot', { format: 'png' })
mkdirSync(join(process.cwd(), 'artifacts'), { recursive: true })
writeFileSync(OUT, Buffer.from(shot.data, 'base64'))
console.log('proof-run-active-terminal:screenshot', OUT)
parent.ws.close()

const secondTabActive =
  Array.isArray(setup?.tabs) && setup.tabs.some((t) => t.active && /powershell 2/i.test(t.title))
const targetedSecond = !!(last?.termKey && last.termKey !== 'term-1')
const activeMatchesTarget = !!(last?.termKey && activeKey && last.termKey === activeKey)
const sawHello = /\bhello\b/i.test(out)
const ok =
  setup?.ok &&
  secondTabActive &&
  targetedSecond &&
  activeMatchesTarget &&
  /node/i.test(last.command || '') &&
  sawHello

if (!ok) {
  console.error('proof-run-active-terminal:fail', {
    secondTabActive,
    targetedSecond,
    activeMatchesTarget,
    sawHello,
    last,
    activeKey,
    setup,
    out: out.slice(-500)
  })
  process.exit(1)
}

console.log('proof-run-active-terminal:ok Run targeted active 2nd terminal', {
  termKey: last.termKey,
  command: last.command
})
process.exit(0)
