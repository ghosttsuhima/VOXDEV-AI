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
  async function send(method, params = {}, timeoutMs = 120000) {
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
  console.error('no workspace page')
  process.exit(1)
}

console.log('page', target.url)
const { ws, send } = connectCdp(target.webSocketDebuggerUrl)
await send('Runtime.enable')

const login = await send('Runtime.evaluate', {
  expression: `(() => {
    const offline = [...document.querySelectorAll('button')].find((b) =>
      /offline|continue/i.test(b.textContent || '')
    )
    if (offline) {
      offline.click()
      return 'clicked-offline'
    }
    const email = document.querySelector('input[type="email"]')
    const pass = document.querySelector('input[type="password"]')
    const submit = document.querySelector('button[type="submit"]')
    if (email && pass && submit) {
      const set = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
      set.call(email, 'demo@voxdev.local')
      email.dispatchEvent(new Event('input', { bubbles: true }))
      set.call(pass, 'demo')
      pass.dispatchEvent(new Event('input', { bubbles: true }))
      submit.click()
      return 'clicked-login'
    }
    return 'already-in-app:' + !!document.querySelector('.ide-prompt-input')
  })()`,
  returnByValue: true
})
console.log('login', login.result?.value)
await new Promise((r) => setTimeout(r, 1500))

const readyUi = await send('Runtime.evaluate', {
  expression: `({
    composer: !!document.querySelector('.ide-prompt-input'),
    aiAsk: typeof window.electronAPI?.aiAsk === 'function',
    centerChat: !!document.querySelector('.ide-center-chat')
  })`,
  returnByValue: true
})
console.log('ready', readyUi.result?.value)

const ipc = await send('Runtime.evaluate', {
  expression: `(async () => {
    const q = 'Say hi in one short sentence.'
    const result = await window.electronAPI.aiAsk({
      question: q,
      file: null,
      model: 'kimi-k3.1-pro:cloud'
    })
    return { q, result }
  })()`,
  awaitPromise: true,
  returnByValue: true
})
console.log('ipc', JSON.stringify(ipc.result?.value, null, 2))

const ui = await send('Runtime.evaluate', {
  expression: `(async () => {
    const ta = document.querySelector('.ide-prompt-input')
    if (!ta) return { ui: false, reason: 'no composer' }
    const setter = Object.getOwnPropertyDescriptor(
      window.HTMLTextAreaElement.prototype,
      'value'
    ).set
    setter.call(ta, 'Center UI smoke: one-word reply please.')
    ta.dispatchEvent(new Event('input', { bubbles: true }))
    const sendBtn = document.querySelector('.ide-voice-pill')
    if (sendBtn) sendBtn.click()
    else ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    // Wait for note/assistant bubble (402 is fast)
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 250))
      const msgs = [...document.querySelectorAll('.ide-center-msg')]
      if (msgs.some((m) => /402|credits|subscribe|signin|assistant|Ollama/i.test(m.textContent || ''))) {
        break
      }
    }
    const messages = [...document.querySelectorAll('.ide-center-msg')].map((n) => ({
      cls: n.className,
      text: (n.textContent || '').slice(0, 600)
    }))
    return { ui: true, messages }
  })()`,
  awaitPromise: true,
  returnByValue: true
})
console.log('ui', JSON.stringify(ui.result?.value, null, 2))
ws.close()
