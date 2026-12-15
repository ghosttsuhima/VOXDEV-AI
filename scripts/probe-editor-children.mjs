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
  returnByValue: true,
  expression: `(() => {
    const walk = (root, depth = 0) => {
      if (!root || depth > 6) return [];
      const out = [];
      for (const el of Array.from(root.children || [])) {
        const r = el.getBoundingClientRect();
        if (r.width < 20 && r.height < 20) continue;
        out.push({
          depth,
          cls: (el.className || '').toString().slice(0, 100),
          id: el.id || '',
          l: Math.round(r.left),
          w: Math.round(r.width),
          r: Math.round(r.right),
          h: Math.round(r.height)
        });
        out.push(...walk(el, depth + 1));
      }
      return out;
    };
    const editor = document.querySelector('.part.editor');
    const grid = document.querySelector('.editor-group-container')?.parentElement;
    return {
      vw: innerWidth,
      tree: walk(editor),
      groups: Array.from(document.querySelectorAll('.editor-group-container')).map((el) => {
        const r = el.getBoundingClientRect();
        return { cls: (el.className||'').toString().slice(0,80), l: Math.round(r.left), w: Math.round(r.width), r: Math.round(r.right) };
      }),
      splitViewsInEditor: Array.from(document.querySelectorAll('.part.editor .split-view-view')).map((el) => {
        const r = el.getBoundingClientRect();
        return { cls: (el.className||'').toString().slice(0,80), l: Math.round(r.left), w: Math.round(r.width), r: Math.round(r.right), kids: Array.from(el.children).map(c => (c.className||'').toString().slice(0,60)) };
      })
    };
  })()`
})
console.log(JSON.stringify(r.result.value, null, 2))
cdp.ws.close()
