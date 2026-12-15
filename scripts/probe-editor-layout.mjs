import http from 'node:http'

const CDP_PORT = Number(process.env.CDP_PORT || 9222)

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
  if (data instanceof ArrayBuffer) return Buffer.from(data).toString('utf8')
  if (typeof data?.text === 'function') return await data.text()
  if (data?.arrayBuffer) return Buffer.from(await data.arrayBuffer()).toString('utf8')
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

const targets = await getJson(`http://127.0.0.1:${CDP_PORT}/json/list`)
const wb = targets.find(
  (t) =>
    t.webSocketDebuggerUrl &&
    /127\.0\.0\.1(?::\d+)?\//i.test(t.url || '') &&
    !/localhost:5173/i.test(t.url || '') &&
    !/devtools/i.test(t.url || '')
)
if (!wb) {
  console.error('no workbench target', targets.map((t) => ({ type: t.type, url: t.url, title: t.title })))
  process.exit(1)
}

const cdp = connectCdp(wb.webSocketDebuggerUrl)
await cdp.ready
await cdp.send('Runtime.enable')

const result = await cdp.send('Runtime.evaluate', {
  returnByValue: true,
  expression: `(() => {
    const box = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const st = getComputedStyle(el);
      return {
        cls: (el.className && el.className.toString ? el.className.toString() : '').slice(0, 100),
        id: el.id || '',
        l: Math.round(r.left),
        t: Math.round(r.top),
        w: Math.round(r.width),
        h: Math.round(r.height),
        display: st.display,
        position: st.position,
        styleLeft: el.style.left || '',
        styleWidth: el.style.width || '',
        styleTop: el.style.top || '',
        styleHeight: el.style.height || ''
      };
    };
    const ed = document.querySelector('.part.editor');
    const chain = [];
    let cur = ed;
    for (let i = 0; i < 12 && cur; i++) {
      chain.push(box(cur));
      cur = cur.parentElement;
    }
    const views = Array.from(document.querySelectorAll('.split-view-view')).map(box);
    const parts = Array.from(document.querySelectorAll('.part')).map(box);
    return {
      vw: innerWidth,
      vh: innerHeight,
      editor: box(ed),
      monaco: box(document.querySelector('.monaco-editor')),
      chain,
      views,
      parts
    };
  })()`
})

console.log(JSON.stringify(result?.result?.value, null, 2))
cdp.ws.close()
