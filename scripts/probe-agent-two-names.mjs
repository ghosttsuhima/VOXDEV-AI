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

const { ws, send } = connectCdp(target.webSocketDebuggerUrl)
await send('Runtime.enable')

const out = await send('Runtime.evaluate', {
  expression: `(async () => {
    const offline = [...document.querySelectorAll('button')].find((b) =>
      /offline|continue/i.test(b.textContent || '')
    )
    if (offline) offline.click()
    await new Promise((r) => setTimeout(r, 300))
    const newChat = [...document.querySelectorAll('button')].find((b) =>
      /new chat/i.test(b.textContent || '')
    )
    if (newChat) newChat.click()
    await new Promise((r) => setTimeout(r, 300))

    const modelBtn = document.querySelector('.ide-model-btn')
    if (modelBtn) {
      modelBtn.dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true, view: window })
      )
    }
    await new Promise((r) => setTimeout(r, 300))
    const menu = document.querySelector('.ide-dropdown__menu--right')
    const options = [...(menu?.querySelectorAll('button') || [])].map((b) =>
      (b.textContent || '').trim()
    )

    const clickNamed = async (name) => {
      const btn = [...document.querySelectorAll('.ide-dropdown__menu button')].find((b) =>
        new RegExp('^' + name, 'i').test((b.textContent || '').trim())
      )
      if (!btn) {
        const open = document.querySelector('.ide-model-btn')
        if (open) {
          open.dispatchEvent(
            new MouseEvent('click', { bubbles: true, cancelable: true, view: window })
          )
          await new Promise((r) => setTimeout(r, 250))
        }
      }
      const again = [...document.querySelectorAll('.ide-dropdown__menu button')].find((b) =>
        new RegExp('^' + name, 'i').test((b.textContent || '').trim())
      )
      if (!again) return null
      again.dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true, view: window })
      )
      await new Promise((r) => setTimeout(r, 350))
      const snap = await window.electronAPI.aiSettingsGet()
      const ask = await window.electronAPI.aiAsk({
        question: 'Reply with exactly: ' + (name === 'Groq' ? 'groq-ok' : 'google-ok'),
        file: null,
        provider: name === 'Groq' ? 'groq' : 'google',
        model: 'Auto'
      })
      return {
        provider: snap.provider,
        storedModel: snap.model,
        ok: ask.ok,
        text: ask.ok ? String(ask.text || '').slice(0, 60) : null,
        error: ask.ok ? null : String(ask.error || '').slice(0, 160)
      }
    }

    const google = await clickNamed('Google')
    const groq = await clickNamed('Groq')
    const label = (document.querySelector('.ide-model-btn')?.textContent || '').trim()

    return {
      options,
      onlyTwoNames: options.every((o) => /^Groq|^Google/.test(o)) && options.length === 2,
      buttonLabel: label,
      google,
      groq
    }
  })()`,
  awaitPromise: true,
  returnByValue: true
})

console.log(JSON.stringify(out.result?.value ?? out, null, 2))
ws.close()
