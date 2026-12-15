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
    // Escape quick input
    for (let i = 0; i < 5; i++) {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true, keyCode: 27, which: 27 }));
      await new Promise((r) => setTimeout(r, 80));
    }
    const monaco = document.querySelector('.monaco-editor');
    const mr = monaco.getBoundingClientRect();
    const hits = [];
    for (const el of document.querySelectorAll('*')) {
      const r = el.getBoundingClientRect();
      if (r.width < 20 || r.height < 20) continue;
      // overlaps the gap to the right of monaco
      if (r.left >= mr.right - 5 && r.left < innerWidth - 5 && r.width > 20) {
        hits.push({
          cls: (el.className || '').toString().slice(0, 100),
          id: el.id || '',
          tag: el.tagName,
          l: Math.round(r.left),
          w: Math.round(r.width),
          r: Math.round(r.right),
          h: Math.round(r.height),
          text: (el.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 50)
        });
      }
    }
    hits.sort((a, b) => b.w - a.w);
    const container = document.querySelector('.editor-container')?.getBoundingClientRect();
    const instance = document.querySelector('.editor-instance')?.getBoundingClientRect();
    const qi = document.querySelector('.quick-input-widget');
    return {
      vw: innerWidth,
      monaco: { l: Math.round(mr.left), w: Math.round(mr.width), r: Math.round(mr.right) },
      container: container && { w: Math.round(container.width), r: Math.round(container.right) },
      instance: instance && { w: Math.round(instance.width), r: Math.round(instance.right) },
      qi: qi && {
        display: getComputedStyle(qi).display,
        ...(() => {
          const r = qi.getBoundingClientRect();
          return { l: Math.round(r.left), w: Math.round(r.width), t: Math.round(r.top), h: Math.round(r.height) };
        })()
      },
      rightHits: hits.slice(0, 20),
      text: (document.body.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 120)
    };
  })()`
})
console.log(JSON.stringify(r.result.value, null, 2))
cdp.ws.close()
