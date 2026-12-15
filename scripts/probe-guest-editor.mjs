import http from 'node:http'

function getJson(url) {
  return new Promise((resolve, reject) => {
    http
      .get(url, (res) => {
        let body = ''
        res.setEncoding('utf8')
        res.on('data', (c) => (body += c))
        res.on('end', () => resolve(JSON.parse(body)))
      })
      .on('error', reject)
  })
}

const list = await getJson('http://127.0.0.1:9222/json/list')
const guest = list.find((t) => /127\.0\.0\.1/.test(t.url || '') && /folder=/.test(t.url || ''))
console.log('guest', guest && { type: guest.type, url: guest.url })
if (!guest?.webSocketDebuggerUrl) process.exit(1)

const ws = new WebSocket(guest.webSocketDebuggerUrl)
await new Promise((resolve, reject) => {
  ws.addEventListener('open', resolve, { once: true })
  ws.addEventListener('error', reject, { once: true })
})
let id = 1
async function send(method, params = {}, timeoutMs = 10000) {
  const mid = id++
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout ' + method)), timeoutMs)
    const onmsg = async (ev) => {
      const text = typeof ev.data === 'string' ? ev.data : await ev.data.text?.() || String(ev.data)
      const msg = JSON.parse(text)
      if (msg.id !== mid) return
      clearTimeout(timer)
      ws.removeEventListener('message', onmsg)
      if (msg.error) reject(new Error(JSON.stringify(msg.error)))
      else resolve(msg.result)
    }
    ws.addEventListener('message', onmsg)
    ws.send(JSON.stringify({ id: mid, method, params }))
  })
}

await send('Runtime.enable')
const r = await send('Runtime.evaluate', {
  returnByValue: true,
  expression: `({
    wb: !!document.querySelector('.monaco-workbench'),
    ed: !!document.querySelector('.monaco-editor'),
    lines: document.querySelectorAll('.view-line').length,
    tabs: Array.from(document.querySelectorAll('.tab')).map((t) => (t.textContent || '').trim()).slice(0, 10),
    preview: Array.from(document.querySelectorAll('.view-line')).map((n) => n.textContent || '').join('\\n').slice(0, 200),
    title: document.title,
    ready: typeof window.__voxdevOpenFile,
    last: window.__voxdevLastOpen || null
  })`
})
console.log(JSON.stringify(r?.result?.value, null, 2))
ws.close()
