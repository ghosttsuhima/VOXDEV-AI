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
  async function send(method, params = {}, timeoutMs = 90000) {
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

if (!target?.webSocketDebuggerUrl) {
  console.error('no page')
  process.exit(1)
}

const { ws, send } = connectCdp(target.webSocketDebuggerUrl)
await send('Runtime.enable')

await send('Runtime.evaluate', {
  expression: `(() => {
    const offline = [...document.querySelectorAll('button')].find((b) =>
      /offline|continue/i.test(b.textContent || '')
    )
    if (offline) offline.click()
    return true
  })()`,
  returnByValue: true
})
await new Promise((r) => setTimeout(r, 1000))

const status = await send('Runtime.evaluate', {
  expression: `(async () => {
    await window.electronAPI.aiSettingsSetModel({ model: 'gemini-3.8-flash' })
    const snap = await window.electronAPI.aiSettingsGet()
    return {
      hasApiKey: snap.hasApiKey,
      model: snap.model,
      provider: snap.provider,
      formOpen: !!document.querySelector('.ide-center-keyform'),
      composer: !!document.querySelector('.ide-prompt-input')
    }
  })()`,
  awaitPromise: true,
  returnByValue: true
})
console.log('status', JSON.stringify(status.result?.value))

const hasKey = status.result?.value?.hasApiKey
if (!hasKey) {
  console.log('WAITING_FOR_USER_SAVE')
  ws.close()
  process.exit(0)
}

const chat = await send('Runtime.evaluate', {
  expression: `(async () => {
    const q = 'Reply with exactly: gemini-ok'
    const result = await window.electronAPI.aiAsk({
      question: q,
      file: null,
      model: 'gemini-3.8-flash'
    })
    // Drive center composer UI so the same page shows the exchange
    const ta = document.querySelector('.ide-prompt-input')
    if (ta) {
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLTextAreaElement.prototype,
        'value'
      ).set
      setter.call(ta, q)
      ta.dispatchEvent(new Event('input', { bubbles: true }))
      const sendBtn = document.querySelector('.ide-voice-pill')
      if (sendBtn) sendBtn.click()
      await new Promise((r) => setTimeout(r, result.ok ? 1500 : 500))
    }
    const msgs = [...document.querySelectorAll('.ide-center-msg')].map((n) => ({
      cls: n.className,
      text: (n.textContent || '').slice(0, 200)
    }))
    return {
      q,
      ok: result.ok,
      text: result.ok ? String(result.text || '').slice(0, 240) : null,
      error: result.ok ? null : String(result.error || '').slice(0, 300),
      uiMessages: msgs.slice(-4)
    }
  })()`,
  awaitPromise: true,
  returnByValue: true
})
console.log('chat', JSON.stringify(chat.result?.value, null, 2))
ws.close()
