import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'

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
  async function send(method, params = {}, timeoutMs = 60000) {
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

// Login if needed
await send('Runtime.evaluate', {
  expression: `(() => {
    const offline = [...document.querySelectorAll('button')].find((b) =>
      /offline|continue/i.test(b.textContent || '')
    )
    if (offline) offline.click()
    return !!document.querySelector('.ide-prompt-input')
  })()`,
  returnByValue: true
})
await new Promise((r) => setTimeout(r, 1200))

// Reproduce old bug path: native value without React state, click Save (fixed path reads DOM)
const ui = await send('Runtime.evaluate', {
  expression: `(async () => {
    let formToggle = [...document.querySelectorAll('button')].find((b) =>
      /google api key|set google/i.test(b.textContent || '')
    )
    if (formToggle) formToggle.click()
    await new Promise((r) => setTimeout(r, 200))
    const input = document.querySelector('#ide-google-api-key')
    const btn = [...document.querySelectorAll('button')].find((b) =>
      /^\\s*Save key\\s*$/i.test(b.textContent || '')
    )
    if (!input || !btn) return { ok: false, reason: 'missing ui', input: !!input, btn: !!btn }
    // Simulate paste that did not update React controlled state
    input.focus()
    input.value = 'PROBE-ONLY-NOT-A-REAL-KEY'
    // Do NOT dispatch React-friendly input event — old code would no-op; new code reads DOM
    btn.click()
    await new Promise((r) => setTimeout(r, 800))
    const snap = await window.electronAPI.aiSettingsGet()
    const notes = [...document.querySelectorAll('.ide-center-msg--note')].map((n) =>
      (n.textContent || '').slice(0, 160)
    )
    return { ok: true, hasApiKey: snap.hasApiKey, settingsDir: snap.settingsDir, notes }
  })()`,
  awaitPromise: true,
  returnByValue: true
})

const value = ui.result?.value
console.log('uiSave', JSON.stringify(value, null, 2))

if (value?.settingsDir) {
  const keyFile = path.join(value.settingsDir, 'google.key')
  const exists = fs.existsSync(keyFile)
  console.log(JSON.stringify({ keyFileExists: exists, bytes: exists ? fs.statSync(keyFile).size : 0 }))
  // Do not print file contents. Clear probe key.
  await send('Runtime.evaluate', {
    expression: `window.electronAPI.aiSettingsClearKey()`,
    awaitPromise: true,
    returnByValue: true
  })
}

ws.close()
