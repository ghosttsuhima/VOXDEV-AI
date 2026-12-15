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

function connectCdp(wsUrl) {
  const ws = new WebSocket(wsUrl)
  let nextId = 1
  const pending = new Map()
  const ready = new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true })
    ws.addEventListener('error', reject, { once: true })
  })
  ws.addEventListener('message', async (event) => {
    const text =
      typeof event.data === 'string'
        ? event.data
        : Buffer.from(await event.data.arrayBuffer()).toString('utf8')
    const msg = JSON.parse(text)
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
        reject(new Error(`timeout ${method}`))
      }, timeoutMs)
      pending.set(id, { resolve, reject, timer })
      ws.send(JSON.stringify({ id, method, params }))
    })
  }
  return { ws, send }
}

const list = await getJson('http://127.0.0.1:9222/json/list')
const target =
  list.find(
    (t) =>
      t.type === 'page' &&
      String(t.url).includes('localhost:5173') &&
      !String(t.url).includes('view=ide')
  ) || list.find((t) => t.type === 'page')
console.log('url', target?.url)

const { ws, send } = connectCdp(target.webSocketDebuggerUrl)
await send('Runtime.enable')
const out = await send('Runtime.evaluate', {
  expression: `(async () => {
    const newChat = [...document.querySelectorAll('button')].find((b) =>
      /new chat/i.test(b.textContent || '')
    )
    if (newChat) newChat.click()
    await new Promise((r) => setTimeout(r, 400))
    const before = {
      toggle: !!document.querySelector('.ide-center-key-toggle'),
      form: !!document.querySelector('.ide-center-keyform'),
      input: !!document.querySelector('#ide-home-api-key'),
      stage: !!document.querySelector('.ide-center-stage'),
      chat: !!document.querySelector('.ide-center-chat')
    }
    const toggle = document.querySelector('.ide-center-key-toggle')
    const toggleText = toggle ? (toggle.textContent || '').trim().slice(0, 100) : null
    if (toggle) {
      toggle.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }))
    }
    await new Promise((r) => setTimeout(r, 600))
    const after = {
      toggle: !!document.querySelector('.ide-center-key-toggle'),
      form: !!document.querySelector('.ide-center-keyform'),
      input: !!document.querySelector('#ide-home-api-key'),
      saveBtn: [...document.querySelectorAll('button')].some((b) => /save key/i.test(b.textContent || ''))
    }
    return { before, after, toggleText, newChat: !!newChat }
  })()`,
  awaitPromise: true,
  returnByValue: true
})
console.log(JSON.stringify(out.result?.value, null, 2))
ws.close()
