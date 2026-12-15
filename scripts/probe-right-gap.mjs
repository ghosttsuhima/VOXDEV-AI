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
    const vw = innerWidth;
    const hits = [];
    const all = document.querySelectorAll('div, aside, section');
    for (const el of all) {
      const r = el.getBoundingClientRect();
      if (r.width < 40 || r.height < 40) continue;
      // elements that occupy the right gap (past scrollbar ~2686)
      if (r.left >= 2600 && r.right > 2700) {
        hits.push({
          cls: (el.className || '').toString().slice(0, 100),
          id: el.id || '',
          l: Math.round(r.left),
          r: Math.round(r.right),
          w: Math.round(r.width),
          h: Math.round(r.height),
          text: (el.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 60)
        });
      }
    }
    hits.sort((a, b) => b.w - a.w);
    const monaco = document.querySelector('.monaco-editor');
    const mr = monaco?.getBoundingClientRect();
    const overflow = monaco?.querySelector('.overflow-guard')?.getBoundingClientRect();
    const lines = monaco?.querySelector('.lines-content, .view-lines')?.getBoundingClientRect();
    const scrollable = monaco?.querySelector('.monaco-scrollable-element')?.getBoundingClientRect();
    return {
      vw,
      monaco: mr && { l: Math.round(mr.left), w: Math.round(mr.width), r: Math.round(mr.right) },
      overflow: overflow && { l: Math.round(overflow.left), w: Math.round(overflow.width), r: Math.round(overflow.right) },
      lines: lines && { l: Math.round(lines.left), w: Math.round(lines.width), r: Math.round(lines.right) },
      scrollable: scrollable && { l: Math.round(scrollable.left), w: Math.round(scrollable.width), r: Math.round(scrollable.right) },
      rightHits: hits.slice(0, 15),
      qi: !!document.querySelector('.quick-input-widget'),
      qiDisplay: document.querySelector('.quick-input-widget') && getComputedStyle(document.querySelector('.quick-input-widget')).display
    };
  })()`
})
console.log(JSON.stringify(r.result.value, null, 2))
cdp.ws.close()
