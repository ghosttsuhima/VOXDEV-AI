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
const r = await cdp.send('Runtime.evaluate', {
  awaitPromise: true,
  returnByValue: true,
  expression: `(async () => {
    const box = (el) => {
      const r = el.getBoundingClientRect();
      return {
        cls: (el.className || '').toString().slice(0, 90),
        id: el.id || '',
        l: Math.round(r.left),
        t: Math.round(r.top),
        w: Math.round(r.width),
        h: Math.round(r.height),
        display: getComputedStyle(el).display,
        left: el.style.left,
        width: el.style.width
      };
    };
    const views = Array.from(document.querySelectorAll('.split-view-view'))
      .map(box)
      .filter((v) => v.w > 5 || v.h > 5);
    const parts = Array.from(document.querySelectorAll('.part')).map(box);
    const ed = document.querySelector('.part.editor');
    const group = document.querySelector('.editor-group-container');
    const instance = document.querySelector('.editor-instance, .monaco-editor');
    // Dismiss quick input if open
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true, keyCode: 27, which: 27 }));
    await new Promise((r) => setTimeout(r, 200));
    try { window.__voxdevFill?.(); } catch (_) {}
    await new Promise((r) => setTimeout(r, 300));
    const monaco = document.querySelector('.monaco-editor')?.getBoundingClientRect();
    const vs = document.querySelector('.monaco-editor .scrollbar.vertical')?.getBoundingClientRect();
    return {
      vw: innerWidth,
      vh: innerHeight,
      views,
      parts,
      editor: ed && box(ed),
      group: group && box(group),
      instance: instance && box(instance),
      afterFill: {
        monaco: monaco && { l: Math.round(monaco.left), w: Math.round(monaco.width), r: Math.round(monaco.right) },
        vscroll: vs && { l: Math.round(vs.left), r: Math.round(vs.right), rightGap: Math.round(innerWidth - vs.right) },
        qi: document.querySelector('.quick-input-widget') && getComputedStyle(document.querySelector('.quick-input-widget')).display
      }
    };
  })()`
})
console.log(JSON.stringify(r.result.value, null, 2))
cdp.ws.close()
