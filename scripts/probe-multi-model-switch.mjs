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

if (!target?.webSocketDebuggerUrl) {
  console.error('no page')
  process.exit(1)
}

const { ws, send } = connectCdp(target.webSocketDebuggerUrl)
await send('Runtime.enable')

const result = await send('Runtime.evaluate', {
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

    const snap = await window.electronAPI.aiSettingsGet()
    const listed = await window.electronAPI.aiListModels()
    const keyFormOpen = !!document.querySelector('.ide-center-keyform')
    const providerSwitch = !!document.querySelector('.ide-provider-switch')

    // Open model dropdown
    const modelBtn = document.querySelector('.ide-model-btn')
    if (modelBtn) {
      modelBtn.dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true, view: window })
      )
    }
    await new Promise((r) => setTimeout(r, 700))
    const menu = document.querySelector('.ide-dropdown__menu--models')
    const labels = [...(menu?.querySelectorAll('.ide-model-menu__label') || [])].map((el) =>
      (el.textContent || '').trim()
    )
    const options = [...(menu?.querySelectorAll('button') || [])].map((b) =>
      (b.textContent || '').trim().slice(0, 80)
    )

    // Prefer a google model then a groq model for switch proof
    const googleBtn = [...(menu?.querySelectorAll('button') || [])].find((b) => {
      const t = b.textContent || ''
      return /gemini-3\.5-flash-lite|gemini-3\.1-flash-lite|gemini-3-flash-preview/i.test(t)
    })
    const groqBtn = [...(menu?.querySelectorAll('button') || [])].find((b) =>
      /gpt-oss|llama|qwen|mixtral|gemma/i.test(b.textContent || '')
    )

    let googleChat = null
    let groqChat = null

    if (googleBtn && snap.hasGoogleKey) {
      googleBtn.dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true, view: window })
      )
      await new Promise((r) => setTimeout(r, 400))
      const after = await window.electronAPI.aiSettingsGet()
      const ask = await window.electronAPI.aiAsk({
        question: 'Reply with exactly: google-ok',
        file: null,
        provider: 'google',
        model: after.model
      })
      googleChat = {
        provider: after.provider,
        model: after.model,
        ok: ask.ok,
        text: ask.ok ? String(ask.text || '').slice(0, 80) : null,
        error: ask.ok ? null : String(ask.error || '').slice(0, 180)
      }
    }

    // Re-open menu for groq pick
    const modelBtn2 = document.querySelector('.ide-model-btn')
    if (modelBtn2) {
      modelBtn2.dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true, view: window })
      )
    }
    await new Promise((r) => setTimeout(r, 700))
    const menu2 = document.querySelector('.ide-dropdown__menu--models')
    const groqBtn2 = [...(menu2?.querySelectorAll('button') || [])].find((b) =>
      /gpt-oss|llama|qwen|mixtral|gemma/i.test(b.textContent || '')
    )
    if ((groqBtn2 || groqBtn) && snap.hasGroqKey) {
      const btn = groqBtn2 || groqBtn
      btn.dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true, view: window })
      )
      await new Promise((r) => setTimeout(r, 400))
      const after = await window.electronAPI.aiSettingsGet()
      const ask = await window.electronAPI.aiAsk({
        question: 'Reply with exactly: groq-ok',
        file: null,
        provider: 'groq',
        model: after.model
      })
      groqChat = {
        provider: after.provider,
        model: after.model,
        ok: ask.ok,
        text: ask.ok ? String(ask.text || '').slice(0, 80) : null,
        error: ask.ok ? null : String(ask.error || '').slice(0, 180)
      }
    }

    return {
      hasGroqKey: snap.hasGroqKey,
      hasGoogleKey: snap.hasGoogleKey,
      settingsDir: snap.settingsDir,
      projectSecretsDir: snap.projectSecretsDir,
      keyFormOpen,
      providerSwitchPresent: providerSwitch,
      modelGroups: labels,
      optionCount: options.length,
      sampleOptions: options.slice(0, 12),
      listedCounts: {
        total: listed.models?.length ?? 0,
        groq: (listed.models || []).filter((m) => m.provider === 'groq').length,
        google: (listed.models || []).filter((m) => m.provider === 'google').length
      },
      googleChat,
      groqChat
    }
  })()`,
  awaitPromise: true,
  returnByValue: true
})

console.log('raw', JSON.stringify(result, null, 2).slice(0, 2000))
const value = result.result?.value
console.log(JSON.stringify(value, null, 2))

if (value?.settingsDir) {
  const groq = path.join(value.settingsDir, 'groq.key')
  const google = path.join(value.settingsDir, 'google.key')
  console.log(
    JSON.stringify({
      userDataGroq: fs.existsSync(groq),
      userDataGoogle: fs.existsSync(google),
      projectSecretsDir: value.projectSecretsDir,
      projectGroq: value.projectSecretsDir
        ? fs.existsSync(path.join(value.projectSecretsDir, 'groq.key'))
        : false,
      projectGoogle: value.projectSecretsDir
        ? fs.existsSync(path.join(value.projectSecretsDir, 'google.key'))
        : false
    })
  )
}

ws.close()
