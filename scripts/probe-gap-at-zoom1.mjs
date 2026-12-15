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
const page = targets.find((t) => t.type === 'page' && /view=ide/i.test(t.url || '') && t.webSocketDebuggerUrl)
const parent = connectCdp(page.webSocketDebuggerUrl)
await parent.ready
await parent.send('Runtime.enable')
await parent.send('Runtime.evaluate', {
  expression: `(() => { const wv = document.querySelector('webview'); wv?.setZoomFactor?.(1); wv?.setZoomLevel?.(0); return wv?.getZoomFactor?.(); })()`
})
parent.ws.close()

const wb = targets.find(
  (t) =>
    t.webSocketDebuggerUrl &&
    /127\.0\.0\.1(?::\d+)?\//i.test(t.url || '') &&
    !/localhost:5173/i.test(t.url || '') &&
    !/devtools/i.test(t.url || '')
)
const guest = connectCdp(wb.webSocketDebuggerUrl)
await guest.ready
await guest.send('Runtime.enable')
const r = await guest.send('Runtime.evaluate', {
  returnByValue: true,
  expression: `(() => {
    const monaco = document.querySelector('.monaco-editor');
    const mr = monaco?.getBoundingClientRect();
    const hits = [];
    for (const el of document.querySelectorAll('div, iframe, webview, aside, section')) {
      const r = el.getBoundingClientRect();
      if (r.width < 30 || r.height < 30) continue;
      if (mr && r.left >= mr.right - 2 && r.left < innerWidth - 2) {
        hits.push({
          cls: (el.className || '').toString().slice(0, 90),
          id: el.id || '',
          tag: el.tagName,
          l: Math.round(r.left),
          w: Math.round(r.width),
          r: Math.round(r.right),
          h: Math.round(r.height),
          text: (el.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 40)
        });
      }
    }
    hits.sort((a, b) => b.w - a.w);
    const groups = Array.from(document.querySelectorAll('.editor-group-container')).map((el) => {
      const r = el.getBoundingClientRect();
      return { cls: (el.className||'').toString().slice(0,60), l: Math.round(r.left), w: Math.round(r.width), text: (el.innerText||'').slice(0,40) };
    });
    const container = document.querySelector('.editor-container')?.getBoundingClientRect();
    const views = Array.from(document.querySelectorAll('.split-view-view')).map((el) => {
      const r = el.getBoundingClientRect();
      if (r.width < 20) return null;
      return {
        l: Math.round(r.left), w: Math.round(r.width), h: Math.round(r.height),
        kids: Array.from(el.children).map((c) => (c.className||'').toString().slice(0,50)),
        styleLeft: el.style.left, styleWidth: el.style.width
      };
    }).filter(Boolean);
    return {
      vw: innerWidth, dpr: devicePixelRatio,
      monaco: mr && { w: Math.round(mr.width), r: Math.round(mr.right) },
      container: container && { w: Math.round(container.width), r: Math.round(container.right) },
      groups,
      views,
      rightHits: hits.slice(0, 15)
    };
  })()`
})
console.log(JSON.stringify(r.result.value, null, 2))
guest.ws.close()
