import http from 'node:http'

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

async function waitFor(predicate, label, timeoutMs = 45000) {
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
if (!page) {
  console.error('no page')
  process.exit(1)
}

const nav = connectCdp(page.webSocketDebuggerUrl)
await nav.ready
await nav.send('Page.enable')
await nav.send('Page.navigate', { url: IDE_URL })
nav.ws.close()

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

await new Promise((r) => setTimeout(r, 5000))
const frame = connectCdp(workbenchFrame.webSocketDebuggerUrl)
await frame.ready
await frame.send('Runtime.enable')

const open = await frame.send('Runtime.evaluate', {
  awaitPromise: true,
  returnByValue: true,
  expression: `(async () => {
    const openName = 'index.js';
    const sidebar = document.querySelector('.part.sidebar');
    if (sidebar) {
      sidebar.style.setProperty('display', 'block', 'important');
      sidebar.style.setProperty('width', '1px', 'important');
      sidebar.style.setProperty('opacity', '0', 'important');
      sidebar.style.setProperty('visibility', 'visible', 'important');
      sidebar.style.setProperty('pointer-events', 'auto', 'important');
    }
    // Also expand the split-view that holds sidebar so rows exist
    document.querySelectorAll('.split-view-view').forEach((view) => {
      if (!(view instanceof HTMLElement)) return;
      if (view.querySelector(':scope > .part.sidebar')) {
        view.style.setProperty('display', 'block', 'important');
        view.style.setProperty('width', '1px', 'important');
        view.style.setProperty('visibility', 'visible', 'important');
        view.style.setProperty('opacity', '1', 'important');
        view.style.removeProperty('height');
      }
    });
    await new Promise((r) => setTimeout(r, 300));
    const rows = Array.from(document.querySelectorAll('.monaco-list-row'));
    const labels = rows.map((r) => (r.getAttribute('aria-label') || r.textContent || '').trim()).slice(0, 20);
    const match = rows.find((r) => {
      const label = (r.getAttribute('aria-label') || r.textContent || '');
      return /index\\.js/i.test(label);
    });
    if (match) {
      match.click();
      match.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, view: window }));
    }
    await new Promise((r) => setTimeout(r, 1200));
    const ed = document.querySelector('.part.editor');
    const monaco = document.querySelector('.monaco-editor');
    const lines = Array.from(document.querySelectorAll('.view-line')).map((n) => n.textContent || '').join('\\n');
    const tabs = Array.from(document.querySelectorAll('.tab')).map((t) => (t.textContent || '').trim());
    const r = ed ? ed.getBoundingClientRect() : null;
    const mr = monaco ? monaco.getBoundingClientRect() : null;
    const scrollbars = Array.from(document.querySelectorAll('.monaco-editor .scrollbar, .monaco-editor .slider, .decorationsOverviewRuler')).map((el) => {
      const b = el.getBoundingClientRect();
      return {
        cls: (el.className || '').toString().slice(0, 80),
        l: Math.round(b.left),
        t: Math.round(b.top),
        w: Math.round(b.width),
        h: Math.round(b.height)
      };
    });
    const bg = monaco ? getComputedStyle(monaco).backgroundColor : '';
    const visibleText = (document.body.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 300);
    return {
      opened: !!match,
      labels,
      tabs,
      lines: lines.slice(0, 300),
      editor: r && { l: Math.round(r.left), t: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) },
      monaco: mr && { l: Math.round(mr.left), t: Math.round(mr.top), w: Math.round(mr.width), h: Math.round(mr.height) },
      bg,
      scrollbars,
      visibleText,
      vw: innerWidth,
      vh: innerHeight
    };
  })()`
})

console.log(JSON.stringify(open?.result?.value, null, 2))
frame.ws.close()
