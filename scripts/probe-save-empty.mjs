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

const { ws, send } = connectCdp(target.webSocketDebuggerUrl)
await send('Runtime.enable')
const out = await send('Runtime.evaluate', {
  expression: `(async () => {
    const newChat = [...document.querySelectorAll('button')].find((b) =>
      /new chat/i.test(b.textContent || '')
    )
    if (newChat) newChat.click()
    await new Promise((r) => setTimeout(r, 300))
    let input = document.querySelector('#ide-home-api-key')
    if (!input) {
      const toggle = document.querySelector('.ide-center-key-toggle')
      if (toggle) {
        toggle.dispatchEvent(
          new MouseEvent('click', { bubbles: true, cancelable: true, view: window })
        )
      }
      await new Promise((r) => setTimeout(r, 500))
      input = document.querySelector('#ide-home-api-key')
    }
    const saveBtn = [...document.querySelectorAll('.ide-center-keyform__actions button')].find((b) =>
      /save key/i.test(b.textContent || '')
    )
    if (!input || !saveBtn) return { ok: false, reason: 'no form' }
    input.value = ''
    input.dispatchEvent(new Event('input', { bubbles: true }))
    saveBtn.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, view: window })
    )
    await new Promise((r) => setTimeout(r, 400))
    const notes = [...document.querySelectorAll('.ide-center-msg--note')].map((n) =>
      (n.textContent || '').slice(0, 120)
    )
    const emptyNote = notes.some((n) => /key field is empty/i.test(n))
    const snap = await window.electronAPI.aiSettingsGet()
    return {
      ok: emptyNote,
      emptyNote,
      notes: notes.slice(-2),
      formId: input.id,
      hasGroqKey: snap.hasGroqKey,
      provider: snap.provider
    }
  })()`,
  awaitPromise: true,
  returnByValue: true
})
console.log(JSON.stringify(out.result?.value, null, 2))
ws.close()
