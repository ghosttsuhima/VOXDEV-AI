import http from 'node:http'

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
  async function send(method, params = {}, timeoutMs = 30000) {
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

const targets = await getJson('http://127.0.0.1:9222/json/list')
const wb = targets.find(
  (t) =>
    t.webSocketDebuggerUrl &&
    /127\.0\.0\.1(?::\d+)?\//i.test(t.url || '') &&
    !/localhost:5173/i.test(t.url || '') &&
    !/devtools/i.test(t.url || '')
)
const cdp = connectCdp(wb.webSocketDebuggerUrl)
await cdp.ready
await cdp.send('Runtime.enable')

const result = await cdp.send('Runtime.evaluate', {
  awaitPromise: true,
  returnByValue: true,
  expression: `(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    window.__voxdevFillPaused = true;
    const steps = [];
    const fireKey = (target, opts) => {
      const ev = new KeyboardEvent('keydown', Object.assign({ bubbles: true, cancelable: true, composed: true }, opts));
      target.dispatchEvent(ev);
      return !ev.defaultPrevented;
    };
    const workbench = document.querySelector('.monaco-workbench') || document.body;
    workbench.focus?.();
    document.activeElement?.blur?.();
    await sleep(50);

    // Try several targets for Ctrl+P
    for (const target of [document, document.body, workbench, window]) {
      fireKey(target, { key: 'p', code: 'KeyP', ctrlKey: true, keyCode: 80, which: 80 });
    }
    await sleep(500);
    let qi = document.querySelector('.quick-input-widget');
    steps.push({ afterCtrlP: !!qi, display: qi && getComputedStyle(qi).display, vis: qi && getComputedStyle(qi).visibility });

    // Fallback: click command center / use F1 then type
    if (!qi || getComputedStyle(qi).display === 'none') {
      for (const target of [document, document.body, workbench]) {
        fireKey(target, { key: 'p', code: 'KeyP', ctrlKey: true, metaKey: false, keyCode: 80, which: 80 });
      }
      await sleep(400);
      qi = document.querySelector('.quick-input-widget');
      steps.push({ afterCtrlP2: !!qi });
    }

    // Sidebar fallback with fill paused
    const sidebar = document.querySelector('.part.sidebar');
    const sideView = Array.from(document.querySelectorAll('.split-view-view')).find((v) => v.querySelector(':scope > .part.sidebar'));
    for (const el of [sideView, sidebar]) {
      if (!(el instanceof HTMLElement)) continue;
      el.style.setProperty('display', 'block', 'important');
      el.style.setProperty('width', '220px', 'important');
      el.style.setProperty('min-width', '220px', 'important');
      el.style.setProperty('height', '100%', 'important');
      el.style.setProperty('opacity', '1', 'important');
      el.style.setProperty('visibility', 'visible', 'important');
      el.style.setProperty('pointer-events', 'auto', 'important');
      el.style.setProperty('left', '0px', 'important');
      el.style.setProperty('z-index', '1000', 'important');
    }
    await sleep(400);
    const rows = Array.from(document.querySelectorAll('.monaco-list-row')).map((r) => ({
      label: (r.getAttribute('aria-label') || r.textContent || '').trim(),
      w: Math.round(r.getBoundingClientRect().width),
      h: Math.round(r.getBoundingClientRect().height)
    }));
    steps.push({ rows: rows.slice(0, 10), sideView: !!sideView, sidebar: !!sidebar });

    const match = Array.from(document.querySelectorAll('.monaco-list-row')).find((r) =>
      /index\\.js/i.test(r.getAttribute('aria-label') || r.textContent || '')
    );
    if (match) {
      match.scrollIntoView();
      match.focus();
      match.click();
      match.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window }));
      match.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window }));
      match.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, view: window }));
      // Enter key on focused row
      fireKey(match, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13 });
    }
    await sleep(800);
    const tabs = Array.from(document.querySelectorAll('.tab')).map((t) => (t.textContent || '').trim());
    const lines = Array.from(document.querySelectorAll('.view-line')).map((n) => n.textContent || '').join('\\n');
    window.__voxdevFillPaused = false;
    try { window.__voxdevFill?.(); } catch (_) {}
    await sleep(300);
    return {
      steps,
      matched: !!match,
      tabs,
      lines: lines.slice(0, 200),
      title: document.title,
      editorBox: (() => {
        const ed = document.querySelector('.part.editor');
        if (!ed) return null;
        const r = ed.getBoundingClientRect();
        return { l: Math.round(r.left), t: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) };
      })()
    };
  })()`
})

console.log(JSON.stringify(result?.result?.value, null, 2))
cdp.ws.close()
