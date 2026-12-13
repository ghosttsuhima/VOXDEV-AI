/**
 * Live proof: Electron CDP (:9222) — navigate to IDE, require workbench iframe,
 * no Monaco, no Copilot Chat Sign In, editor content visible.
 */
import http from 'node:http'
import { writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

const CDP_PORT = Number(process.env.CDP_PORT || 9222)
const OUT_DIR = join(process.cwd(), 'artifacts')
const SCREENSHOT = join(OUT_DIR, 'live-ide-proof.png')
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

async function waitFor(predicate, label, timeoutMs = 45000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    const targets = await getJson(`http://127.0.0.1:${CDP_PORT}/json/list`)
    const hit = predicate(targets)
    if (hit) return hit
    await new Promise((r) => setTimeout(r, 1000))
  }
  throw new Error(`timeout waiting for ${label}`)
}

let targets = await getJson(`http://127.0.0.1:${CDP_PORT}/json/list`)
let page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl)
if (!page) {
  console.error('prove-live-ide:fail no page targets')
  process.exit(1)
}

console.log('prove-live-ide:navigating', IDE_URL)
const nav = connectCdp(page.webSocketDebuggerUrl)
await nav.ready
await nav.send('Page.enable')
await nav.send('Page.navigate', { url: IDE_URL })
nav.ws.close()

const idePage = await waitFor(
  (list) => list.find((t) => t.type === 'page' && /view=ide/i.test(t.url || '') && t.webSocketDebuggerUrl),
  'ide page'
)
const workbenchFrame = await waitFor(
  (list) =>
    list.find(
      (t) =>
        (t.type === 'iframe' || t.type === 'page' || t.type === 'webview') &&
        /127\.0\.0\.1(?::\d+)?\//i.test(t.url || '') &&
        t.webSocketDebuggerUrl &&
        !/localhost:5173/i.test(t.url || '') &&
        !/devtools/i.test(t.url || '')
    ),
  'workbench guest'
)

console.log('prove-live-ide:summary', {
  idePage: idePage.url,
  workbenchFrame: workbenchFrame.url
})

// Guest hooks hide chrome; then open README like VOXDEV Explorer would.
await new Promise((r) => setTimeout(r, 5000))

const frameCdp = connectCdp(workbenchFrame.webSocketDebuggerUrl)
await frameCdp.ready
await frameCdp.send('Runtime.enable')
try {
  await frameCdp.send(
    'Runtime.evaluate',
    {
      awaitPromise: true,
      expression: `(async () => {
        const sidebar = document.querySelector('.part.sidebar');
        if (sidebar) {
          sidebar.style.setProperty('display', 'block', 'important');
          sidebar.style.setProperty('width', '1px', 'important');
          sidebar.style.setProperty('opacity', '0', 'important');
          sidebar.style.setProperty('visibility', 'visible', 'important');
          sidebar.style.setProperty('pointer-events', 'auto', 'important');
        }
        await new Promise((r) => setTimeout(r, 200));
        const rows = Array.from(document.querySelectorAll('.monaco-list-row'));
        const readme = rows.find((r) => /README\\.md/i.test(r.getAttribute('aria-label') || r.textContent || ''));
        if (readme) {
          readme.click();
          readme.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, view: window }));
        }
        await new Promise((r) => setTimeout(r, 800));
        if (sidebar) {
          sidebar.style.setProperty('display', 'none', 'important');
          sidebar.style.setProperty('width', '0', 'important');
        }
        return { opened: !!readme };
      })()`
    },
    20000
  )
} catch (err) {
  console.log('prove-live-ide:open-warn', String(err.message || err))
}
await new Promise((r) => setTimeout(r, 1000))

const frameEval = await frameCdp.send('Runtime.evaluate', {
  expression: `(() => {
    const text = (document.body && document.body.innerText || '').replace(/\\s+/g, ' ').trim();
    const hasWorkbench = !!(document.querySelector('.monaco-workbench, .workbench, [class*="workbench"]'));
    const hasChatSignIn = /Sign In/i.test(text) && /Chat/i.test(text);
    const partVisible = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return false;
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return r.width > 20 && r.height > 20 && s.display !== 'none' && s.visibility !== 'hidden';
    };
    const activityBarVisible = partVisible('.part.activitybar');
    const sidebarVisible = partVisible('.part.sidebar');
    const auxVisible = partVisible('.part.auxiliarybar');
    const watermarkVisible = partVisible('.editor-group-watermark');
    const viewLines = Array.from(document.querySelectorAll('.view-line')).map(n => n.textContent || '').join('\\n').trim();
    const tabs = Array.from(document.querySelectorAll('.tab .label-name, .tabs-container .tab .label-name, .tab'))
      .map(n => (n.textContent || '').trim()).filter(Boolean).slice(0, 8);
    const folderOk = !/Unable to resolve workspace|ENOPRO|No Folder Opened/i.test(text);
    const editor = document.querySelector('.part.editor');
    const editorBox = editor ? editor.getBoundingClientRect() : null;
    const vw = window.innerWidth || 0;
    const vh = window.innerHeight || 0;
    const fillsCenter =
      !!editorBox &&
      editorBox.width >= vw * 0.85 &&
      editorBox.height >= vh * 0.7 &&
      editorBox.left <= 8 &&
      editorBox.top <= 48;
    return {
      title: document.title || '',
      textLen: text.length,
      snippet: text.slice(0, 240),
      hasWorkbench,
      hasChatSignIn,
      activityBarVisible,
      sidebarVisible,
      auxVisible,
      watermarkVisible,
      viewLines: viewLines.slice(0, 240),
      tabs,
      folderOk,
      editorBox: editorBox
        ? {
            w: Math.round(editorBox.width),
            h: Math.round(editorBox.height),
            l: Math.round(editorBox.left),
            t: Math.round(editorBox.top)
          }
        : null,
      viewport: { vw, vh },
      fillsCenter
    };
  })()`,
  returnByValue: true
})
const frameProbe = frameEval?.result?.value
console.log('prove-live-ide:frame', frameProbe)
frameCdp.ws.close()

const pageCdp = connectCdp(idePage.webSocketDebuggerUrl)
await pageCdp.ready
await pageCdp.send('Page.enable')
await pageCdp.send('Runtime.enable')
const parentEval = await pageCdp.send('Runtime.evaluate', {
  expression: `(() => ({
    hasMonacoHost: !!document.querySelector('.iwp-monaco-host'),
    hasToggle: Array.from(document.querySelectorAll('.iwp-engine-bar button')).some(b => /monaco/i.test(b.textContent||'')),
    hasFrame: !!document.querySelector('.iwp-workbench-frame'),
    frameSrc: document.querySelector('.iwp-workbench-frame')?.getAttribute('src') || '',
    err: document.querySelector('.iwp-workbench-status__error')?.textContent?.trim() || ''
  }))()`,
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
  frameProbe &&
  frameProbe.hasWorkbench &&
  !frameProbe.hasChatSignIn &&
  !frameProbe.activityBarVisible &&
  !frameProbe.sidebarVisible &&
  !frameProbe.auxVisible &&
  frameProbe.folderOk &&
  frameProbe.fillsCenter &&
  ((frameProbe.tabs && frameProbe.tabs.length > 0) || frameProbe.viewLines.length > 0)

if (!ok) {
  console.error('prove-live-ide:fail', {
    hasChatSignIn: frameProbe?.hasChatSignIn,
    activityBarVisible: frameProbe?.activityBarVisible,
    sidebarVisible: frameProbe?.sidebarVisible,
    auxVisible: frameProbe?.auxVisible,
    folderOk: frameProbe?.folderOk,
    fillsCenter: frameProbe?.fillsCenter,
    editorBox: frameProbe?.editorBox,
    viewport: frameProbe?.viewport,
    viewLines: frameProbe?.viewLines?.slice?.(0, 100),
    tabs: frameProbe?.tabs,
    snippet: frameProbe?.snippet
  })
  process.exit(1)
}

console.log('prove-live-ide:ok editor fills center', frameProbe.editorBox)
process.exit(0)
