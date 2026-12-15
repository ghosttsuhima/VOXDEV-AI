import http from 'node:http'
import { writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

const CDP_PORT = Number(process.env.CDP_PORT || 9222)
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
    await new Promise((r) => setTimeout(r, 800))
  }
  throw new Error(`timeout waiting for ${label}`)
}

let targets = await getJson(`http://127.0.0.1:${CDP_PORT}/json/list`)
let page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl)
const nav = connectCdp(page.webSocketDebuggerUrl)
await nav.ready
await nav.send('Page.enable')
await nav.send('Page.navigate', { url: IDE_URL })
nav.ws.close()

const idePage = await waitFor(
  (list) => list.find((t) => t.type === 'page' && /view=ide/i.test(t.url || '') && t.webSocketDebuggerUrl),
  'ide'
)
const workbenchFrame = await waitFor(
  (list) =>
    list.find(
      (t) =>
        t.webSocketDebuggerUrl &&
        /127\.0\.0\.1(?::\d+)?\//i.test(t.url || '') &&
        !/localhost:5173/i.test(t.url || '') &&
        !/devtools/i.test(t.url || '')
    ),
  'workbench'
)

await new Promise((r) => setTimeout(r, 6000))

const parent = connectCdp(idePage.webSocketDebuggerUrl)
await parent.ready
await parent.send('Runtime.enable')
const click = await parent.send('Runtime.evaluate', {
  awaitPromise: true,
  returnByValue: true,
  expression: `(async () => {
    const nodes = Array.from(document.querySelectorAll('button, [role="treeitem"], .iwp-tree-row, .iwp-file, .iwp-explorer *'));
    const hit = nodes.find((n) => /index\\.js/i.test((n.textContent || '').trim()) && (n.textContent || '').trim().length < 40);
    if (hit) {
      hit.click();
      hit.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, view: window }));
    }
    await new Promise((r) => setTimeout(r, 2000));
    return {
      clicked: !!hit,
      label: hit ? (hit.textContent || '').trim().slice(0, 40) : '',
      err: document.querySelector('.iwp-workbench-status__error')?.textContent || '',
      hasFrame: !!document.querySelector('.iwp-workbench-frame'),
      stageText: (document.querySelector('.iwp-editor-stage')?.innerText || '').slice(0, 120)
    };
  })()`
})
console.log('parent', JSON.stringify(click?.result?.value, null, 2))

const frame = connectCdp(workbenchFrame.webSocketDebuggerUrl)
await frame.ready
await frame.send('Runtime.enable')
const probe = await frame.send('Runtime.evaluate', {
  returnByValue: true,
  expression: `(() => {
    const ed = document.querySelector('.part.editor');
    const monaco = document.querySelector('.monaco-editor');
    const lines = Array.from(document.querySelectorAll('.view-line')).map(n => n.textContent || '').join('\\n');
    const tabs = Array.from(document.querySelectorAll('.tab')).map(t => (t.textContent || '').trim());
    const r = ed?.getBoundingClientRect();
    const mr = monaco?.getBoundingClientRect();
    const vscroll = document.querySelector('.monaco-editor .scrollbar.vertical');
    const vs = vscroll?.getBoundingClientRect();
    return {
      tabs,
      lines: lines.slice(0, 200),
      editor: r && { l: Math.round(r.left), t: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) },
      monaco: mr && { l: Math.round(mr.left), t: Math.round(mr.top), w: Math.round(mr.width), h: Math.round(mr.height), bg: getComputedStyle(monaco).backgroundColor },
      vscroll: vs && { l: Math.round(vs.left), w: Math.round(vs.width), rightGap: Math.round((window.innerWidth || 0) - vs.right) },
      vw: innerWidth,
      vh: innerHeight,
      bodyText: (document.body.innerText || '').replace(/\\s+/g,' ').trim().slice(0, 200)
    };
  })()`
})
console.log('frame', JSON.stringify(probe?.result?.value, null, 2))

const shot = await parent.send('Page.captureScreenshot', { format: 'png' })
mkdirSync(join(process.cwd(), 'artifacts'), { recursive: true })
writeFileSync(join(process.cwd(), 'artifacts', 'open-index-proof.png'), Buffer.from(shot.data, 'base64'))
console.log('screenshot artifacts/open-index-proof.png')
parent.ws.close()
frame.ws.close()
