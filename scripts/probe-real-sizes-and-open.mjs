import http from 'node:http'
import { writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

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
    const targets = await getJson('http://127.0.0.1:9222/json/list')
    const hit = predicate(targets)
    if (hit) return hit
    await new Promise((r) => setTimeout(r, 700))
  }
  throw new Error('timeout ' + label)
}

let targets = await getJson('http://127.0.0.1:9222/json/list')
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
const parentSize = await parent.send('Runtime.evaluate', {
  returnByValue: true,
  expression: `(() => {
    const frame = document.querySelector('webview, .iwp-workbench-frame');
    const r = frame?.getBoundingClientRect();
    return { vw: innerWidth, dpr: devicePixelRatio, frame: r && { w: Math.round(r.width), h: Math.round(r.height) } };
  })()`
})
console.log('parentSize', parentSize.result.value)

const guest = connectCdp(workbenchFrame.webSocketDebuggerUrl)
await guest.ready
await guest.send('Runtime.enable')
const before = await guest.send('Runtime.evaluate', {
  returnByValue: true,
  expression: `(() => {
    const monaco = document.querySelector('.monaco-editor')?.getBoundingClientRect();
    const vs = document.querySelector('.monaco-editor .scrollbar.vertical')?.getBoundingClientRect();
    const ed = document.querySelector('.part.editor')?.getBoundingClientRect();
    return {
      vw: innerWidth, vh: innerHeight, dpr: devicePixelRatio,
      editor: ed && { w: Math.round(ed.width), h: Math.round(ed.height), l: Math.round(ed.left) },
      monaco: monaco && { w: Math.round(monaco.width), l: Math.round(monaco.left) },
      vscroll: vs && { l: Math.round(vs.left), r: Math.round(vs.right), rightGap: Math.round(innerWidth - vs.right) },
      tabs: Array.from(document.querySelectorAll('.tab')).map(t => (t.textContent||'').trim()),
      lines: Array.from(document.querySelectorAll('.view-line')).map(n => n.textContent||'').join('\\n').slice(0,80)
    };
  })()`
})
console.log('beforeOpen', before.result.value)

const opened = await guest.send('Runtime.evaluate', {
  awaitPromise: true,
  returnByValue: true,
  expression: `(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const fire = (opts) => document.dispatchEvent(new KeyboardEvent('keydown', Object.assign({ bubbles: true, cancelable: true, composed: true }, opts)));
    window.__voxdevFillPaused = true;
    try {
      const workbench = document.querySelector('.monaco-workbench') || document.body;
      workbench.focus?.();
      fire({ key: 'p', code: 'KeyP', ctrlKey: true, keyCode: 80, which: 80 });
      await sleep(500);
      let input = document.querySelector('.quick-input-widget input');
      for (let i = 0; i < 15 && !input; i++) { await sleep(100); input = document.querySelector('.quick-input-widget input'); }
      if (!input) return { err: 'no-input', qi: !!document.querySelector('.quick-input-widget') };
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
      setter?.call(input, 'index.js');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await sleep(500);
      const picks = Array.from(document.querySelectorAll('.quick-input-widget .monaco-list-row'));
      const labels = picks.map(p => (p.getAttribute('aria-label')||p.textContent||'').trim()).slice(0,8);
      const pick = picks.find(p => /index\\.js/i.test(p.getAttribute('aria-label')||p.textContent||''));
      if (pick) {
        pick.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window }));
        pick.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window }));
        pick.click();
      } else {
        fire({ key: 'Enter', code: 'Enter', keyCode: 13, which: 13 });
      }
      await sleep(800);
      // dismiss leftover quick input
      fire({ key: 'Escape', code: 'Escape', keyCode: 27, which: 27 });
      await sleep(200);
      return {
        labels,
        picked: !!pick,
        tabs: Array.from(document.querySelectorAll('.tab')).map(t => (t.textContent||'').trim()),
        lines: Array.from(document.querySelectorAll('.view-line')).map(n => n.textContent||'').join('\\n').slice(0,120),
        title: document.title
      };
    } finally {
      window.__voxdevFillPaused = false;
      try { window.__voxdevFill?.(); } catch (_) {}
    }
  })()`
})
console.log('opened', opened.result.value)

const after = await guest.send('Runtime.evaluate', {
  returnByValue: true,
  expression: `(() => {
    const monaco = document.querySelector('.monaco-editor')?.getBoundingClientRect();
    const vs = document.querySelector('.monaco-editor .scrollbar.vertical')?.getBoundingClientRect();
    const ed = document.querySelector('.part.editor')?.getBoundingClientRect();
    const mm = document.querySelector('.minimap');
    return {
      vw: innerWidth, dpr: devicePixelRatio,
      editor: ed && { w: Math.round(ed.width), l: Math.round(ed.left) },
      monaco: monaco && { w: Math.round(monaco.width) },
      vscroll: vs && { l: Math.round(vs.left), r: Math.round(vs.right), rightGap: Math.round(innerWidth - vs.right), onRight: Math.abs(innerWidth - vs.right) <= 20 },
      minimapDisplay: mm && getComputedStyle(mm).display,
      fillsCenter: !!ed && ed.width >= innerWidth * 0.85 && ed.left <= 8,
      lines: Array.from(document.querySelectorAll('.view-line')).map(n => n.textContent||'').join('\\n').slice(0,120),
      tabs: Array.from(document.querySelectorAll('.tab')).map(t => (t.textContent||'').trim()),
      black: (() => {
        const bg = monaco && getComputedStyle(document.querySelector('.monaco-editor')).backgroundColor;
        const hasLines = document.querySelectorAll('.view-line').length > 0;
        return { bg, hasLines };
      })()
    };
  })()`
})
console.log('afterOpen', after.result.value)

const shot = await parent.send('Page.captureScreenshot', { format: 'png' })
mkdirSync(join(process.cwd(), 'artifacts'), { recursive: true })
writeFileSync(join(process.cwd(), 'artifacts', 'open-index-proof.png'), Buffer.from(shot.data, 'base64'))
console.log('screenshot ok')
parent.ws.close()
guest.ws.close()
