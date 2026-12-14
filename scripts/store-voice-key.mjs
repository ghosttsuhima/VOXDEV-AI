/**
 * Store HeyGen Voice Turbo (OpenRouter) key into encrypted voice.key via CDP.
 * Usage: set VOXDEV_VOICE_KEY then `node scripts/store-voice-key.mjs`
 * Never prints the key value.
 */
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
          } catch (e) {
            reject(e)
          }
        })
      })
      .on('error', reject)
  })
}

async function withCdp(fn) {
  const list = await getJson('http://127.0.0.1:9222/json/list')
  const pages = list.filter((t) => t.type === 'page')
  const target =
    pages.find((t) => /index\.html|localhost:5173|file:/i.test(String(t.url))) || pages[0]
  if (!target?.webSocketDebuggerUrl) throw new Error('no CDP page')
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  let nextId = 1
  const pending = new Map()
  await new Promise((resolve, reject) => {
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
      const entry = pending.get(msg.id)
      pending.delete(msg.id)
      clearTimeout(entry.timer)
      if (msg.error) entry.reject(new Error(JSON.stringify(msg.error)))
      else entry.resolve(msg.result)
    }
  })
  const send = (method, params = {}, timeoutMs = 60000) => {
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
  try {
    return await fn({ send })
  } finally {
    ws.close()
  }
}

const key = (process.env.VOXDEV_VOICE_KEY || '').trim()
if (!key) {
  console.error('STORE_VOICE_KEY_FAIL missing VOXDEV_VOICE_KEY env')
  process.exit(1)
}
if (!/^sk-or-v1-/i.test(key) && !/^sk-or-/i.test(key)) {
  console.error('STORE_VOICE_KEY_FAIL expected OpenRouter-style sk-or- key prefix')
  process.exit(1)
}

const result = await withCdp(async ({ send }) => {
  await send('Runtime.enable')
  // Pass key as Runtime.callFunctionOn argument — not embedded in source text of logs.
  const { result: remoteObj } = await send('Runtime.evaluate', {
    expression: `({ api: window.electronAPI })`,
    returnByValue: false
  })
  if (!remoteObj?.objectId) throw new Error('no electronAPI object')

  const call = await send('Runtime.callFunctionOn', {
    objectId: remoteObj.objectId,
    functionDeclaration: `async function (key) {
      if (!this.api?.aiSettingsSetVoiceKey) return { ok: false, error: 'aiSettingsSetVoiceKey missing' }
      const r = await this.api.aiSettingsSetVoiceKey({ key })
      return {
        ok: !!r.ok,
        hasVoiceKey: !!r.hasVoiceKey,
        providerLabel: r.voiceProviderLabel || null,
        model: r.voiceModel || r.voice?.model || null,
        error: r.error || null
      }
    }`,
    arguments: [{ value: key }],
    awaitPromise: true,
    returnByValue: true
  })
  return call.result?.value
})

if (!result?.ok || !result.hasVoiceKey) {
  console.error('STORE_VOICE_KEY_FAIL', result?.error || 'unknown')
  process.exit(1)
}
console.log(
  JSON.stringify({
    ok: true,
    hasVoiceKey: true,
    providerLabel: result.providerLabel,
    model: result.model
  })
)
