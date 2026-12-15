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
    // Force a real size change so Monaco's ResizeObserver / layout runs.
    const host = document.querySelector('.editor-container') || document.querySelector('.monaco-editor');
    if (host instanceof HTMLElement) {
      const w = host.getBoundingClientRect().width;
      host.style.setProperty('width', Math.max(100, w - 40) + 'px', 'important');
      window.dispatchEvent(new Event('resize'));
      await sleep(50);
      host.style.setProperty('width', '100%', 'important');
      host.style.setProperty('height', '100%', 'important');
      window.dispatchEvent(new Event('resize'));
      await sleep(100);
      // Also nudge the workbench part
      const part = document.querySelector('.part.editor');
      if (part instanceof HTMLElement) {
        part.style.setProperty('width', (window.innerWidth - 1) + 'px', 'important');
        window.dispatchEvent(new Event('resize'));
        await sleep(50);
        part.style.setProperty('width', '100%', 'important');
        window.dispatchEvent(new Event('resize'));
      }
    }
    await sleep(200);
    // Try monaco global
    let layoutCalls = 0;
    try {
      if (window.monaco?.editor?.getEditors) {
        for (const ed of window.monaco.editor.getEditors()) {
          ed.layout?.();
          layoutCalls += 1;
        }
      }
    } catch (e) {}
    const monaco = document.querySelector('.monaco-editor')?.getBoundingClientRect();
    const vs = document.querySelector('.monaco-editor .scrollbar.vertical')?.getBoundingClientRect();
    const guard = document.querySelector('.overflow-guard')?.getBoundingClientRect();
    return {
      vw: innerWidth,
      layoutCalls,
      monaco: monaco && { w: Math.round(monaco.width), r: Math.round(monaco.right) },
      guard: guard && { w: Math.round(guard.width), r: Math.round(guard.right) },
      vscroll: vs && { l: Math.round(vs.left), r: Math.round(vs.right), rightGap: Math.round(innerWidth - vs.right) },
      lines: Array.from(document.querySelectorAll('.view-line')).map(n => n.textContent || '').join('\\n').slice(0, 60)
    };
  })()`
})
console.log(JSON.stringify(r.result.value, null, 2))
cdp.ws.close()
