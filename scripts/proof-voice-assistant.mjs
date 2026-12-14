/**
 * Prove cloud STT (Groq Whisper / OpenRouter) + HeyGen TTS.
 * Round-trip: TTS PCM → WAV → STT. Never prints secrets or audio.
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

function pcmToWavBase64(pcmBase64, sampleRate = 44100) {
  const pcm = Buffer.from(pcmBase64, 'base64')
  const header = Buffer.alloc(44)
  header.write('RIFF', 0)
  header.writeUInt32LE(36 + pcm.length, 4)
  header.write('WAVE', 8)
  header.write('fmt ', 12)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(sampleRate, 24)
  header.writeUInt32LE(sampleRate * 2, 28)
  header.writeUInt16LE(2, 32)
  header.writeUInt16LE(16, 34)
  header.write('data', 36)
  header.writeUInt32LE(pcm.length, 40)
  return Buffer.concat([header, pcm]).toString('base64')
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
  const send = (method, params = {}, timeoutMs = 120000) => {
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

const phrase = 'Hello VOXDEV voice assistant proof'
const result = await withCdp(async ({ send, url }) => {
  await send('Runtime.enable')

  const boot = await send('Runtime.evaluate', {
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
      await sleep(700)
      const api = window.electronAPI
      if (!api?.aiStt || !api?.aiTts || !api?.aiSttStatus) {
        return { ok: false, error: 'STT/TTS IPC missing — rebuild/restart Electron' }
      }
      const sttStatus = await api.aiSttStatus()
      const ttsStatus = await api.aiTtsStatus()
      const tts = await api.aiTts({ text: ${JSON.stringify(phrase)}, voice: 'nadine' })
      return {
        ok: true,
        sttStatus,
        ttsStatus,
        ttsOk: !!tts.ok,
        ttsBytes: tts.ok ? tts.bytes : 0,
        ttsSampleRate: tts.ok ? tts.sampleRate : null,
        ttsError: tts.ok ? null : tts.error || null,
        audioBase64: tts.ok ? tts.audioBase64 : null,
        micBtnHome: !!document.querySelector('.ide-mic-btn'),
        micBtnIde: !!document.querySelector('.iwp-mic-btn'),
        usesWebSpeechInUi: /Speech recognition error: network/i.test(document.body?.innerText || '')
      }
    })()`,
    awaitPromise: true,
    returnByValue: true
  })

  const bootVal = boot.result?.value
  if (!bootVal?.ok || !bootVal.ttsOk || !bootVal.audioBase64) {
    return { pageUrl: url, ...(bootVal || { ok: false, error: 'boot failed' }) }
  }

  const wavBase64 = pcmToWavBase64(bootVal.audioBase64, bootVal.ttsSampleRate || 44100)
  // Pass WAV via callFunctionOn argument — do not log audio.
  const { result: remoteObj } = await send('Runtime.evaluate', {
    expression: `({ api: window.electronAPI })`,
    returnByValue: false
  })
  if (!remoteObj?.objectId) throw new Error('no electronAPI')

  const sttCall = await send('Runtime.callFunctionOn', {
    objectId: remoteObj.objectId,
    functionDeclaration: `async function (wavBase64) {
      const r = await this.api.aiStt({ audioBase64: wavBase64, format: 'wav', language: 'en' })
      return {
        ok: !!r.ok,
        text: r.ok ? r.text : null,
        backend: r.ok ? r.backend : r.backend || null,
        providerLabel: r.ok ? r.providerLabel : null,
        model: r.ok ? r.model : null,
        error: r.ok ? null : r.error || null,
        status: r.ok ? null : r.status || null
      }
    }`,
    arguments: [{ value: wavBase64 }],
    awaitPromise: true,
    returnByValue: true
  })

  const stt = sttCall.result?.value || { ok: false, error: 'no stt result' }
  const transcript = (stt.text || '').toLowerCase()
  const heard =
    transcript.includes('voxdev') ||
    transcript.includes('voice') ||
    transcript.includes('hello') ||
    transcript.includes('assistant') ||
    transcript.includes('proof')

  // UI scan across pages
  const list = await getJson('http://127.0.0.1:9222/json/list')
  const pages = list.filter((t) => t.type === 'page')
  let micBtnHome = !!bootVal.micBtnHome
  let micBtnIde = !!bootVal.micBtnIde
  if (!micBtnHome || !micBtnIde) {
    try {
      await send('Runtime.evaluate', {
        expression: `(async () => {
          if (window.electronAPI?.openIdeWindow) {
            await window.electronAPI.openIdeWindow({
              folderName: 'VOXDEV-AI',
              folderPath: 'C:\\\\Projects\\\\VOXDEV-AI'
            })
          }
          return true
        })()`,
        awaitPromise: true,
        returnByValue: true
      })
      await new Promise((r) => setTimeout(r, 2200))
    } catch {
      /* ignore */
    }
  }
  const pages2 = await getJson('http://127.0.0.1:9222/json/list')
  for (const t of pages2.filter((p) => p.type === 'page' && p.webSocketDebuggerUrl)) {
    try {
      const ws2 = new WebSocket(t.webSocketDebuggerUrl)
      await new Promise((resolve, reject) => {
        ws2.addEventListener('open', resolve, { once: true })
        ws2.addEventListener('error', reject, { once: true })
      })
      const ui = await new Promise((resolve, reject) => {
        const id = 1
        const timer = setTimeout(() => reject(new Error('ui timeout')), 15000)
        ws2.addEventListener('message', (event) => {
          const msg = JSON.parse(typeof event.data === 'string' ? event.data : '')
          if (msg.id === id) {
            clearTimeout(timer)
            resolve(msg.result?.result?.value)
          }
        })
        ws2.send(
          JSON.stringify({
            id,
            method: 'Runtime.evaluate',
            params: {
              expression: `({ home: !!document.querySelector('.ide-mic-btn'), ide: !!document.querySelector('.iwp-mic-btn') })`,
              returnByValue: true
            }
          })
        )
      })
      ws2.close()
      if (ui?.home) micBtnHome = true
      if (ui?.ide) micBtnIde = true
    } catch {
      /* ignore */
    }
  }

  return {
    ok: true,
    pageUrl: url,
    phrase,
    sttStatus: bootVal.sttStatus,
    ttsStatus: {
      enabled: bootVal.ttsStatus?.enabled,
      hasVoiceKey: bootVal.ttsStatus?.hasVoiceKey,
      providerLabel: bootVal.ttsStatus?.providerLabel,
      model: bootVal.ttsStatus?.model
    },
    ttsOk: true,
    ttsBytes: bootVal.ttsBytes,
    sttOk: !!stt.ok,
    sttBackend: stt.backend,
    sttProviderLabel: stt.providerLabel,
    sttModel: stt.model,
    sttError: stt.error,
    transcriptPreview: stt.ok ? String(stt.text).slice(0, 80) : null,
    transcriptMatched: !!heard,
    micBtnHome,
    micBtnIde,
    pagesScanned: pages.length
  }
})

const userDataVoice = path.join(process.env.APPDATA || '', 'voxdev-ai', 'ai-settings', 'voice.key')
const out = {
  ...result,
  voiceKeyFileUserData: fs.existsSync(userDataVoice),
  proof:
    result.ok &&
    result.ttsOk &&
    result.sttOk &&
    result.transcriptMatched &&
    (result.sttStatus?.hasGroqKey ||
      result.sttStatus?.hasOpenRouterKey ||
      result.sttStatus?.hasVoiceKey) &&
    (result.micBtnHome || result.micBtnIde)
      ? 'PROOF_OK'
      : 'PROOF_PARTIAL_OR_FAIL'
}

console.log(JSON.stringify(out, null, 2))
if (out.proof !== 'PROOF_OK') process.exit(1)
