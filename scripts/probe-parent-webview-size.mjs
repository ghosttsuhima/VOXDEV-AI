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
const wb = targets.find(
  (t) =>
    t.webSocketDebuggerUrl &&
    /127\.0\.0\.1(?::\d+)?\//i.test(t.url || '') &&
    !/localhost:5173/i.test(t.url || '')
)
const parent = connectCdp(page.webSocketDebuggerUrl)
await parent.ready
await parent.send('Runtime.enable')
const parentProbe = await parent.send('Runtime.evaluate', {
  returnByValue: true,
  expression: `(() => {
    const frame = document.querySelector('.iwp-workbench-frame, webview.iwp-workbench-frame, webview');
    const host = document.querySelector('.iwp-workbench-webview-host, .iwp-workbench-embed, .iwp-editor-stage');
    const fr = frame?.getBoundingClientRect();
    const hr = host?.getBoundingClientRect();
    return {
      vw: innerWidth,
      vh: innerHeight,
      dpr: devicePixelRatio,
      frame: fr && { l: Math.round(fr.left), w: Math.round(fr.width), h: Math.round(fr.height) },
      host: hr && { l: Math.round(hr.left), w: Math.round(hr.width), h: Math.round(hr.height) },
      center: (() => {
        const c = document.querySelector('.iwp-center, .iwp-editor-column');
        const r = c?.getBoundingClientRect();
        return r && { w: Math.round(r.width), h: Math.round(r.height) };
      })()
    };
  })()`
})
console.log('parent', JSON.stringify(parentProbe.result.value, null, 2))
parent.ws.close()

const guest = connectCdp(wb.webSocketDebuggerUrl)
await guest.ready
await guest.send('Runtime.enable')
const guestProbe = await guest.send('Runtime.evaluate', {
  returnByValue: true,
  expression: `({
    vw: innerWidth,
    vh: innerHeight,
    dpr: devicePixelRatio,
    clientW: document.documentElement.clientWidth,
    monaco: Math.round(document.querySelector('.monaco-editor')?.getBoundingClientRect().width || 0),
    editorPart: Math.round(document.querySelector('.part.editor')?.getBoundingClientRect().width || 0),
    outerW: window.outerWidth
  })`
})
console.log('guest', JSON.stringify(guestProbe.result.value, null, 2))
guest.ws.close()
