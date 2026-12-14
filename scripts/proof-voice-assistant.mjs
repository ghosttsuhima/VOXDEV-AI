/**
 * Prove voice assistant wiring: STT support flag, encrypted voice key slot,
 * and HeyGen Voice Turbo TTS via OpenRouter. Never prints secrets or audio.
 */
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
  const send = (method, params = {}, timeoutMs = 90000) => {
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
    return await fn({ send, url: target.url })
  } finally {
    ws.close()
  }
}

async function listPageTargets() {
  const list = await getJson('http://127.0.0.1:9222/json/list')
  return list.filter((t) => t.type === 'page' && t.webSocketDebuggerUrl)
}

async function evalOnTarget(target, expression) {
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
  const send = (method, params = {}, timeoutMs = 90000) => {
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
    await send('Runtime.enable')
    const evalResult = await send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true
    })
    return evalResult.result?.value
  } finally {
    ws.close()
  }
}

const result = await withCdp(async ({ send, url }) => {
  await send('Runtime.enable')
  await send('Page.enable')

  const evalResult = await send('Runtime.evaluate', {
    expression: `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
      const clickText = (re) => {
        const el = [...document.querySelectorAll('button,a')].find((b) =>
          re.test(b.textContent || '')
        )
        if (el) el.click()
        return !!el
      }
      clickText(/private offline|continue in private|offline mode|continue offline/i)
      await sleep(900)
      clickText(/new chat/i)
      await sleep(600)

      const api = window.electronAPI
      if (!api?.aiTtsStatus || !api?.aiTts || !api?.aiSettingsGet) {
        return { ok: false, error: 'voice IPC missing — rebuild/restart Electron' }
      }
      const status = await api.aiTtsStatus()
      const snap = await api.aiSettingsGet()
      const stt =
        typeof window.SpeechRecognition !== 'undefined' ||
        typeof window.webkitSpeechRecognition !== 'undefined'
      let mic = { ok: false, error: 'skipped' }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
        for (const t of stream.getTracks()) t.stop()
        mic = { ok: true }
      } catch (e) {
        mic = { ok: false, error: e && e.message ? e.message : String(e) }
      }

      const tts = await api.aiTts({
        text: 'VOXDEV voice assistant proof.',
        voice: snap.voice?.voiceId || 'nadine'
      })

      const micBtnHome = !!document.querySelector('.ide-mic-btn')
      let micBtnIde = !!document.querySelector('.iwp-mic-btn')
      // Open IDE Agents Window so iwp-mic-btn mounts (if home edit-in-IDE is available).
      if (!micBtnIde && api.openIdeWindow) {
        try {
          await api.openIdeWindow({ folderName: 'VOXDEV-AI', folderPath: 'C:\\\\Projects\\\\VOXDEV-AI' })
          await sleep(2500)
        } catch (_) {}
      }
      micBtnIde = !!document.querySelector('.iwp-mic-btn')

      return {
        ok: true,
        pageUrl: location.href,
        sttSupported: stt,
        micPermission: mic,
        hasVoiceKey: !!status.hasVoiceKey,
        hasFallbackOpenRouterKey: !!status.hasFallbackOpenRouterKey,
        voiceEnabled: !!status.enabled,
        providerLabel: status.providerLabel,
        model: status.model,
        voiceId: status.voiceId,
        snapHasVoiceKey: !!snap.hasVoiceKey,
        agents: (snap.agents || []).map((a) => a.name),
        agentCount: (snap.agents || []).length,
        requiredAgentsPresent: ['KeepGroq', 'Google', 'Meta', 'Anthropic'].every((n) =>
          (snap.agents || []).some((a) => a.name === n)
        ),
        micBtnHome,
        micBtnIde,
        ttsOk: !!tts.ok,
        ttsBytes: tts.ok ? tts.bytes : 0,
        ttsVoice: tts.ok ? tts.voice : null,
        ttsError: tts.ok ? null : tts.error || null,
        ttsStatus: tts.ok ? null : tts.status || null
      }
    })()`,
    awaitPromise: true,
    returnByValue: true
  })

  const base = { pageUrl: url, ...(evalResult.result?.value || { ok: false, error: 'no value' }) }

  // Scan every CDP page for mic buttons (IDE opens a second window).
  let micBtnHomeAny = !!base.micBtnHome
  let micBtnIdeAny = !!base.micBtnIde
  const pagesChecked = []
  const pageTargets = await listPageTargets()
  for (const t of pageTargets) {
    try {
      const ui = await evalOnTarget(
        t,
        `({ url: location.href, home: !!document.querySelector('.ide-mic-btn'), ide: !!document.querySelector('.iwp-mic-btn') })`
      )
      pagesChecked.push(ui)
      if (ui?.home) micBtnHomeAny = true
      if (ui?.ide) micBtnIdeAny = true
    } catch {
      /* ignore */
    }
  }
  return {
    ...base,
    micBtnHome: micBtnHomeAny,
    micBtnIde: micBtnIdeAny,
    pagesChecked
  }
})

const userDataVoice = path.join(
  process.env.APPDATA || '',
  'voxdev-ai',
  'ai-settings',
  'voice.key'
)
const projectVoice = path.join('C:\\Projects\\VOXDEV-AI', '.voxdev', 'secrets', 'voice.key')

const out = {
  ...result,
  voiceKeyFileUserData: fs.existsSync(userDataVoice),
  voiceKeyFileProjectMirror: fs.existsSync(projectVoice),
  proof:
    result.ok &&
    result.ttsOk &&
    result.sttSupported &&
    result.micPermission?.ok &&
    (result.hasVoiceKey || result.hasFallbackOpenRouterKey) &&
    (result.micBtnHome || result.micBtnIde)
      ? 'PROOF_OK'
      : 'PROOF_PARTIAL_OR_FAIL'
}

console.log(JSON.stringify(out, null, 2))
if (out.proof !== 'PROOF_OK') process.exit(1)
