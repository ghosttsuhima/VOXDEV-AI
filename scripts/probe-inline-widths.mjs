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
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const interesting = Array.from(document.querySelectorAll('.editor-container, .editor-instance, .monaco-editor, .overflow-guard, .editor-scrollable, .margin'));
    const before = interesting.map((el) => ({
      cls: (el.className || '').toString().slice(0, 60),
      styleWidth: el.style.width,
      styleHeight: el.style.height,
      w: Math.round(el.getBoundingClientRect().width)
    }));

    // Clear forced styles on monaco internals; set pixel width on editor-container to parent width
    for (const el of interesting) {
      if (/overflow-guard|monaco-editor|editor-scrollable|margin/i.test(el.className || '')) {
        el.style.removeProperty('width');
        el.style.removeProperty('height');
        el.style.removeProperty('max-width');
        el.style.removeProperty('max-height');
      }
    }
    const group = document.querySelector('.editor-group-container');
    const container = document.querySelector('.editor-container');
    const targetW = Math.round(group.getBoundingClientRect().width);
    const targetH = Math.round(group.getBoundingClientRect().height - 40);
    if (container) {
      container.style.setProperty('width', targetW + 'px', 'important');
      container.style.setProperty('height', targetH + 'px', 'important');
    }
    window.dispatchEvent(new Event('resize'));
    await sleep(150);
    // Nudge by 1px then back to force ResizeObserver
    if (container) {
      container.style.setProperty('width', (targetW - 1) + 'px', 'important');
      await sleep(30);
      container.style.setProperty('width', targetW + 'px', 'important');
      window.dispatchEvent(new Event('resize'));
    }
    await sleep(200);

    const vs = document.querySelector('.monaco-editor .scrollbar.vertical')?.getBoundingClientRect();
    const monaco = document.querySelector('.monaco-editor')?.getBoundingClientRect();
    return {
      vw: innerWidth,
      targetW,
      before,
      after: interesting.map((el) => ({
        cls: (el.className || '').toString().slice(0, 60),
        styleWidth: el.style.width,
        w: Math.round(el.getBoundingClientRect().width)
      })),
      monaco: monaco && { w: Math.round(monaco.width) },
      vscroll: vs && { l: Math.round(vs.left), r: Math.round(vs.right), rightGap: Math.round(innerWidth - vs.right) }
    };
  })()`
})
console.log(JSON.stringify(r.result.value, null, 2))
cdp.ws.close()
