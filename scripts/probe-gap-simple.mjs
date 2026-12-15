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
console.log(
  'targets',
  targets.map((t) => ({ type: t.type, title: (t.title || '').slice(0, 40), url: (t.url || '').slice(0, 80) }))
)
const wb = targets.find(
  (t) =>
    t.webSocketDebuggerUrl &&
    /127\.0\.0\.1(?::\d+)?\//i.test(t.url || '') &&
    !/localhost:5173/i.test(t.url || '') &&
    !/devtools/i.test(t.url || '')
)
if (!wb) {
  console.error('no wb')
  process.exit(1)
}
const guest = connectCdp(wb.webSocketDebuggerUrl)
await guest.ready
await guest.send('Runtime.enable')
const r = await guest.send('Runtime.evaluate', {
  returnByValue: true,
  expression: `(() => {
    const monaco = document.querySelector('.monaco-editor');
    const mr = monaco?.getBoundingClientRect();
    const container = document.querySelector('.editor-container')?.getBoundingClientRect();
    const group = document.querySelector('.editor-group-container')?.getBoundingClientRect();
    const hits = [];
    for (const el of document.querySelectorAll('div')) {
      const r = el.getBoundingClientRect();
      if (r.width < 40 || r.height < 40) continue;
      if (mr && r.left >= mr.right - 1 && r.left < innerWidth - 1) {
        hits.push({
          cls: (el.className || '').toString().slice(0, 90),
          l: Math.round(r.left),
          w: Math.round(r.width),
          r: Math.round(r.right),
          h: Math.round(r.height)
        });
      }
    }
    hits.sort((a, b) => b.w - a.w);
    return {
      title: document.title,
      vw: innerWidth,
      monaco: mr && { w: Math.round(mr.width), r: Math.round(mr.right), styleW: monaco.style.width },
      container: container && { w: Math.round(container.width), styleW: document.querySelector('.editor-container')?.style.width },
      group: group && { w: Math.round(group.width) },
      rightHits: hits.slice(0, 12),
      lines: Array.from(document.querySelectorAll('.view-line')).map(n => n.textContent||'').join('\\n').slice(0,80)
    };
  })()`
})
console.log(JSON.stringify(r.result.value, null, 2))
guest.ws.close()
