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

const saveProbe = await send('Runtime.evaluate', {
  expression: `(async () => {
    const offline = [...document.querySelectorAll('button')].find((b) =>
      /offline|continue/i.test(b.textContent || '')
    )
    if (offline) offline.click()
    await new Promise((r) => setTimeout(r, 400))
    const newChat = [...document.querySelectorAll('button')].find((b) =>
      /new chat/i.test(b.textContent || '')
    )
    if (newChat) newChat.click()
    await new Promise((r) => setTimeout(r, 400))
    const toggle = document.querySelector('.ide-center-key-toggle')
    if (toggle) {
      toggle.dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true, view: window })
      )
    }
    await new Promise((r) => setTimeout(r, 600))
    const before = await window.electronAPI.aiSettingsGet()
    const groqBtn = [...document.querySelectorAll('.ide-center-keyform__providers button')].find((b) =>
      /groq/i.test(b.textContent || '')
    )
    if (groqBtn) {
      groqBtn.dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true, view: window })
      )
      await new Promise((r) => setTimeout(r, 200))
    }
    const input = document.querySelector('#ide-home-api-key')
    const saveBtn = [...document.querySelectorAll('.ide-center-keyform__actions button')].find((b) =>
      /save key/i.test(b.textContent || '')
    )
    if (!input || !saveBtn) {
      return {
        ok: false,
        reason: 'missing home key UI',
        input: !!input,
        saveBtn: !!saveBtn,
        hasToggle: !!document.querySelector('.ide-center-key-toggle'),
        hasForm: !!document.querySelector('.ide-center-keyform'),
        settingsDir: before.settingsDir,
        hasGroqKey: before.hasGroqKey
      }
    }
    // Do not overwrite a real user Groq key with a probe value.
    if (before.hasGroqKey) {
      return {
        ok: true,
        skippedOverwrite: true,
        provider: before.provider,
        hasGroqKey: true,
        hasApiKey: before.hasApiKey,
        settingsDir: before.settingsDir,
        formPresent: true,
        homeKeyInputId: input.id,
        notes: []
      }
    }
    input.focus()
    input.value = 'PROBE-GROQ-KEY-NOT-REAL'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new Event('change', { bubbles: true }))
    saveBtn.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, view: window })
    )
    await new Promise((r) => setTimeout(r, 900))
    const snap = await window.electronAPI.aiSettingsGet()
    const notes = [...document.querySelectorAll('.ide-center-msg--note')].map((n) =>
      (n.textContent || '').slice(0, 140)
    )
    await window.electronAPI.aiSettingsClearKey({ provider: 'groq' })
    return {
      ok: !!snap.hasGroqKey,
      skippedOverwrite: false,
      provider: snap.provider,
      hasGroqKey: snap.hasGroqKey,
      hasApiKey: snap.hasApiKey,
      settingsDir: snap.settingsDir,
      formPresent: true,
      notes
    }
  })()`,
  awaitPromise: true,
  returnByValue: true
})

const saveValue = saveProbe.result?.value
console.log('save', JSON.stringify(saveValue, null, 2))

if (saveValue?.settingsDir) {
  const groqFile = path.join(saveValue.settingsDir, 'groq.key')
  console.log(
    JSON.stringify({
      groqKeyExists: fs.existsSync(groqFile),
      bytes: fs.existsSync(groqFile) ? fs.statSync(groqFile).size : 0,
      skippedOverwrite: !!saveValue.skippedOverwrite
    })
  )
}

const chatStatus = await send('Runtime.evaluate', {
  expression: `(async () => {
    const snap = await window.electronAPI.aiSettingsGet()
    if (!snap.hasGroqKey) return { waiting: true, hasGroqKey: false }
    const q = 'Reply with exactly: groq-ok'
    const result = await window.electronAPI.aiAsk({
      question: q,
      file: null,
      provider: 'groq',
      model: 'openai/gpt-oss-120b'
    })
    return {
      waiting: false,
      q,
      ok: result.ok,
      text: result.ok ? String(result.text || '').slice(0, 200) : null,
      error: result.ok ? null : String(result.error || '').slice(0, 280)
    }
  })()`,
  awaitPromise: true,
  returnByValue: true
})
console.log('chat', JSON.stringify(chatStatus.result?.value, null, 2))
ws.close()
