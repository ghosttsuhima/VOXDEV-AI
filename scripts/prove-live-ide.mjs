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

// Lock webview zoom to 1:1 and reload once so Monaco lays out at the real size.
const parentZoom = connectCdp(idePage.webSocketDebuggerUrl)
await parentZoom.ready
await parentZoom.send('Runtime.enable')
let zoomInfo = null
for (let i = 0; i < 25; i++) {
  const z = await parentZoom.send('Runtime.evaluate', {
    awaitPromise: true,
    returnByValue: true,
    expression: `(async () => {
      const wv = document.querySelector('webview');
      if (!wv) return null;
      const before = wv.getZoomFactor?.() ?? 1;
      try { wv.setZoomFactor(1); wv.setZoomLevel(0); } catch (_) {}
      const after = wv.getZoomFactor?.() ?? 1;
      if (Math.abs(before - 1) > 0.05 && !wv.dataset.proveZoomReloaded) {
        wv.dataset.proveZoomReloaded = '1';
        const src = wv.src;
        wv.src = src;
        await new Promise((r) => setTimeout(r, 500));
      }
      return { before, zoom: after, w: Math.round(wv.getBoundingClientRect().width) };
    })()`
  })
  zoomInfo = z?.result?.value
  if (zoomInfo?.zoom === 1) break
  await new Promise((r) => setTimeout(r, 400))
}
console.log('prove-live-ide:zoom', zoomInfo)
parentZoom.ws.close()

// Guest may have remounted after zoom reload.
const workbenchFrame2 = await waitFor(
  (list) =>
    list.find(
      (t) =>
        (t.type === 'iframe' || t.type === 'page' || t.type === 'webview') &&
        /127\.0\.0\.1(?::\d+)?\//i.test(t.url || '') &&
        t.webSocketDebuggerUrl &&
        !/localhost:5173/i.test(t.url || '') &&
        !/devtools/i.test(t.url || '')
    ),
  'workbench guest after zoom'
)

const frameCdp = connectCdp(workbenchFrame2.webSocketDebuggerUrl)
await frameCdp.ready
await frameCdp.send('Runtime.enable')
for (let i = 0; i < 40; i++) {
  const ready = await frameCdp.send('Runtime.evaluate', {
    returnByValue: true,
    expression: `!!document.querySelector('.monaco-workbench') && document.querySelectorAll('.monaco-list-row').length > 0`
  })
  if (ready?.result?.value) break
  await new Promise((r) => setTimeout(r, 400))
}
try {
  const opened = await frameCdp.send(
    'Runtime.evaluate',
    {
      awaitPromise: true,
      returnByValue: true,
      expression: `(async () => {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        window.__voxdevFillPaused = true;
        try {
          // Off-screen explorer activate — does not shrink the editor grid.
          const sidebar = document.querySelector('.part.sidebar');
          const sideView = Array.from(document.querySelectorAll('.split-view-view')).find((v) => v.querySelector(':scope > .part.sidebar'));
          for (const el of [sideView, sidebar]) {
            if (!(el instanceof HTMLElement)) continue;
            el.style.setProperty('position', 'fixed', 'important');
            el.style.setProperty('left', '-10000px', 'important');
            el.style.setProperty('top', '0px', 'important');
            el.style.setProperty('width', '320px', 'important');
            el.style.setProperty('height', '100vh', 'important');
            el.style.setProperty('display', 'block', 'important');
            el.style.setProperty('opacity', '0', 'important');
            el.style.setProperty('visibility', 'visible', 'important');
            el.style.setProperty('pointer-events', 'auto', 'important');
            el.style.setProperty('z-index', '99999', 'important');
          }
          await sleep(300);
          const rows = Array.from(document.querySelectorAll('.monaco-list-row'));
          const match = rows.find((r) => /index\\.js/i.test(r.getAttribute('aria-label') || r.textContent || ''));
          if (match) {
            match.scrollIntoView();
            match.click();
            match.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window }));
            match.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window }));
            match.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, view: window }));
          }
          await sleep(800);
        } finally {
          window.__voxdevFillPaused = false;
          try { window.__voxdevFill?.(); } catch (_) {}
        }
        return {
          tabs: Array.from(document.querySelectorAll('.tab')).map((t) => (t.textContent || '').trim()),
          lines: Array.from(document.querySelectorAll('.view-line')).map((n) => n.textContent || '').join('\\n').slice(0, 120),
          vw: innerWidth,
          monacoW: Math.round(document.querySelector('.monaco-editor')?.getBoundingClientRect().width || 0)
        };
      })()`
    },
    25000
  )
  console.log('prove-live-ide:opened', opened?.result?.value)
} catch (err) {
  console.log('prove-live-ide:open-warn', String(err.message || err))
}
await new Promise((r) => setTimeout(r, 800))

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
    const vscroll = document.querySelector('.monaco-editor .scrollbar.vertical, .monaco-editor .visible.scrollbar.vertical');
    const vs = vscroll ? vscroll.getBoundingClientRect() : null;
    const scrollbarOnRight =
      !vs ||
      vs.width < 1 ||
      (vs.right >= (vw || 0) - 24 && vs.left <= (vw || 0) && vs.left >= (vw || 0) * 0.7);
    const minimapVisible = partVisible('.minimap');
    const monaco = document.querySelector('.monaco-editor');
    const monacoBox = monaco ? monaco.getBoundingClientRect() : null;
    const monacoFills =
      !!monacoBox && monacoBox.width >= (vw || 0) * 0.85 && monacoBox.left <= 8;
    const indexOpen =
      tabs.some((t) => /index\\.js/i.test(t)) || /console\\.log\\(['"]hello['"]\\)/i.test(viewLines);
    const notBlack = indexOpen && viewLines.length > 0 && !/^=+#/.test(viewLines.trim());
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
      fillsCenter,
      scrollbarOnRight,
      minimapVisible,
      indexOpen,
      monacoFills,
      notBlack,
      monacoBox: monacoBox
        ? { w: Math.round(monacoBox.width), l: Math.round(monacoBox.left) }
        : null,
      vscroll: vs
        ? {
            l: Math.round(vs.left),
            r: Math.round(vs.right),
            rightGap: Math.round((vw || 0) - vs.right)
          }
        : null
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
  frameProbe.scrollbarOnRight &&
  frameProbe.monacoFills &&
  !frameProbe.minimapVisible &&
  frameProbe.indexOpen &&
  frameProbe.notBlack &&
  ((frameProbe.tabs && frameProbe.tabs.length > 0) || frameProbe.viewLines.length > 0)

if (!ok) {
  console.error('prove-live-ide:fail', {
    hasChatSignIn: frameProbe?.hasChatSignIn,
    activityBarVisible: frameProbe?.activityBarVisible,
    sidebarVisible: frameProbe?.sidebarVisible,
    auxVisible: frameProbe?.auxVisible,
    folderOk: frameProbe?.folderOk,
    fillsCenter: frameProbe?.fillsCenter,
    scrollbarOnRight: frameProbe?.scrollbarOnRight,
    monacoFills: frameProbe?.monacoFills,
    minimapVisible: frameProbe?.minimapVisible,
    indexOpen: frameProbe?.indexOpen,
    notBlack: frameProbe?.notBlack,
    editorBox: frameProbe?.editorBox,
    monacoBox: frameProbe?.monacoBox,
    vscroll: frameProbe?.vscroll,
    viewport: frameProbe?.viewport,
    viewLines: frameProbe?.viewLines?.slice?.(0, 100),
    tabs: frameProbe?.tabs,
    snippet: frameProbe?.snippet
  })
  process.exit(1)
}

console.log('prove-live-ide:ok index.js open, scrollbar right, fills center', {
  editorBox: frameProbe.editorBox,
  monacoBox: frameProbe.monacoBox,
  vscroll: frameProbe.vscroll,
  tabs: frameProbe.tabs,
  viewport: frameProbe.viewport
})
process.exit(0)
