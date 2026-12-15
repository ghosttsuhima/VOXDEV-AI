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
    const group = document.querySelector('.editor-group-container');
    const nodes = [];
    const walk = (el, depth) => {
      if (!el || depth > 8) return;
      const r = el.getBoundingClientRect();
      nodes.push({
        depth,
        tag: el.tagName,
        cls: (el.className || '').toString().slice(0, 110),
        l: Math.round(r.left),
        w: Math.round(r.width),
        r: Math.round(r.right),
        h: Math.round(r.height)
      });
      for (const c of Array.from(el.children || [])) walk(c, depth + 1);
    };
    walk(group, 0);
    // Also any element with width around 2686 or right edge short of vw
    const short = Array.from(document.querySelectorAll('.editor-group-container *, .monaco-editor'))
      .map((el) => {
        const r = el.getBoundingClientRect();
        return { cls: (el.className||'').toString().slice(0,90), l: Math.round(r.left), w: Math.round(r.width), r: Math.round(r.right) };
      })
      .filter((x) => x.w > 2000 && x.w < 2950)
      .slice(0, 20);
    return { nodes: nodes.filter(n => n.w > 50).slice(0, 40), short };
  })()`
})
console.log(JSON.stringify(r.result.value, null, 2))
cdp.ws.close()
