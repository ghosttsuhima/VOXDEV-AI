import http from 'node:http'

function getJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let body = ''
      res.setEncoding('utf8')
      res.on('data', (c) => (body += c))
      res.on('end', () => { try { resolve(JSON.parse(body)) } catch (e) { reject(e) } })
    }).on('error', reject)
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
    try { msg = JSON.parse(text) } catch { return }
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
      const timer = setTimeout(() => { pending.delete(id); reject(new Error('timeout')) }, timeoutMs)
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
const zoom = await parent.send('Runtime.evaluate', {
  awaitPromise: true,
  returnByValue: true,
  expression: `(async () => {
    const wv = document.querySelector('webview');
    if (!wv) return { err: 'no webview' };
    const before = { zoomFactor: wv.getZoomFactor?.(), zoomLevel: wv.getZoomLevel?.() };
    try { wv.setZoomFactor(1); } catch (e) { return { before, err: String(e) }; }
    try { wv.setZoomLevel(0); } catch (_) {}
    await new Promise(r => setTimeout(r, 500));
    return {
      before,
      after: { zoomFactor: wv.getZoomFactor?.(), zoomLevel: wv.getZoomLevel?.() },
      frame: (() => { const r = wv.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; })()
    };
  })()`
})
console.log('zoom', JSON.stringify(zoom.result.value, null, 2))
parent.ws.close()

const wb = targets.find((t) => t.webSocketDebuggerUrl && /127\\.0\\.0\\.1(?::\\d+)?\\//i.test(t.url || '') && !/localhost:5173/i.test(t.url || ''))
const guest = connectCdp(wb.webSocketDebuggerUrl)
await guest.ready
await guest.send('Runtime.enable')
const g = await guest.send('Runtime.evaluate', {
  returnByValue: true,
  expression: `(() => {
    const monaco = document.querySelector('.monaco-editor')?.getBoundingClientRect();
    const vs = document.querySelector('.monaco-editor .scrollbar.vertical')?.getBoundingClientRect();
    return {
      vw: innerWidth, vh: innerHeight, dpr: devicePixelRatio,
      monaco: monaco && Math.round(monaco.width),
      editor: Math.round(document.querySelector('.part.editor')?.getBoundingClientRect().width || 0),
      rightGap: vs ? Math.round(innerWidth - vs.right) : null,
      lines: Array.from(document.querySelectorAll('.view-line')).map(n => n.textContent||'').join('\\n').slice(0,60)
    };
  })()`
})
console.log('guest', JSON.stringify(g.result.value, null, 2))
guest.ws.close()
