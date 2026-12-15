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

const FILL_JS = `(() => {
  const pin = (el) => {
    if (!(el instanceof HTMLElement)) return;
    el.style.setProperty('position', 'absolute', 'important');
    el.style.setProperty('left', '0px', 'important');
    el.style.setProperty('top', '0px', 'important');
    el.style.setProperty('right', '0px', 'important');
    el.style.setProperty('bottom', '0px', 'important');
    el.style.setProperty('width', '100%', 'important');
    el.style.setProperty('height', '100%', 'important');
    el.style.setProperty('margin', '0', 'important');
    el.style.setProperty('min-width', '0', 'important');
    el.style.setProperty('max-width', 'none', 'important');
    el.style.setProperty('transform', 'none', 'important');
  };
  const collapse = (el) => {
    if (!(el instanceof HTMLElement)) return;
    el.style.setProperty('display', 'none', 'important');
    el.style.setProperty('width', '0px', 'important');
    el.style.setProperty('height', '0px', 'important');
    el.style.setProperty('min-width', '0px', 'important');
    el.style.setProperty('max-width', '0px', 'important');
    el.style.setProperty('left', '0px', 'important');
    el.style.setProperty('top', '0px', 'important');
    el.style.setProperty('visibility', 'hidden', 'important');
    el.style.setProperty('pointer-events', 'none', 'important');
  };
  document.querySelectorAll('.part.activitybar, .part.sidebar, .part.titlebar, .part.statusbar, .part.auxiliarybar, .part.panel, .editor-group-watermark, .chat-welcome-view, .interactive-session, .monaco-sash').forEach(collapse);
  document.querySelectorAll('.split-view-view').forEach((view) => {
    if (!(view instanceof HTMLElement)) return;
    const chromeKid = view.querySelector(':scope > .part.titlebar, :scope > .part.statusbar, :scope > .part.activitybar, :scope > .part.sidebar, :scope > .part.panel, :scope > .part.auxiliarybar, :scope > .part.banner');
    if (chromeKid) collapse(view);
  });
  const editor = document.querySelector('.part.editor');
  if (editor) {
    let el = editor;
    while (el && el !== document.body) {
      if (el.classList && (
        el.classList.contains('split-view-view') ||
        el.classList.contains('split-view-container') ||
        el.classList.contains('monaco-split-view2') ||
        el.classList.contains('monaco-grid-branch-node') ||
        el.classList.contains('monaco-scrollable-element') ||
        el.classList.contains('part')
      )) pin(el);
      el = el.parentElement;
    }
    document.querySelectorAll('.part.editor > .content, .editor-group-container, .editor-container, .editor-instance, .monaco-editor, .overflow-guard').forEach(pin);
  }
  const r = editor ? editor.getBoundingClientRect() : null;
  return {
    l: r && Math.round(r.left),
    t: r && Math.round(r.top),
    w: r && Math.round(r.width),
    h: r && Math.round(r.height),
    vw: innerWidth,
    vh: innerHeight
  };
})()`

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
const r = await cdp.send('Runtime.evaluate', { expression: FILL_JS, returnByValue: true })
console.log('after fill', JSON.stringify(r.result.value, null, 2))
await new Promise((resolve) => setTimeout(resolve, 500))
const r2 = await cdp.send('Runtime.evaluate', {
  returnByValue: true,
  expression: `(() => {
    const ed = document.querySelector('.part.editor');
    const r = ed.getBoundingClientRect();
    return {
      l: Math.round(r.left),
      t: Math.round(r.top),
      w: Math.round(r.width),
      h: Math.round(r.height),
      vw: innerWidth,
      vh: innerHeight,
      fills: r.width >= innerWidth * 0.85 && r.height >= innerHeight * 0.7 && r.left <= 8 && r.top <= 48
    };
  })()`
})
console.log('after 500ms', JSON.stringify(r2.result.value, null, 2))
cdp.ws.close()
