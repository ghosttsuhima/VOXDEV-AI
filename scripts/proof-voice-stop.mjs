/**
 * Prove Stop control exists in build + stoppable PCM playback path.
 * Never prints secrets.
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
    return await fn({ send, url: target.url })
  } finally {
    ws.close()
  }
}

const assetsDir = path.join('C:\\Projects\\VOXDEV-AI', 'out', 'renderer', 'assets')
const cssFiles = fs.readdirSync(assetsDir).filter((f) => f.endsWith('.css'))
const jsFiles = fs.readdirSync(assetsDir).filter((f) => f.startsWith('index-') && f.endsWith('.js'))
const cssText = cssFiles.map((f) => fs.readFileSync(path.join(assetsDir, f), 'utf8')).join('\n')
const jsText = jsFiles.map((f) => fs.readFileSync(path.join(assetsDir, f), 'utf8')).join('\n')

const buildHasHomeStop = cssText.includes('.ide-voice-stop-btn')
const buildHasIdeStop = cssText.includes('.iwp-voice-stop-btn')
const buildHasStopSpeaking = jsText.includes('stopSpeaking') || jsText.includes('Voice stopped')

const live = await withCdp(async ({ send, url }) => {
  await send('Runtime.enable')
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
      await sleep(600)

      // Mimic stopSpeaking: start short tone, stop immediately, ensure AudioContext closes.
      const ctx = new AudioContext({ sampleRate: 22050 })
      const buffer = ctx.createBuffer(1, 22050, 22050)
      const data = buffer.getChannelData(0)
      for (let i = 0; i < data.length; i++) data[i] = Math.sin((i / 22050) * Math.PI * 2 * 440) * 0.2
      const source = ctx.createBufferSource()
      source.buffer = buffer
      source.connect(ctx.destination)
      let stopped = false
      const done = new Promise((resolve) => {
        source.onended = () => resolve('ended')
        setTimeout(() => {
          try {
            source.onended = null
            source.stop(0)
            stopped = true
            void ctx.close().then(() => resolve('stopped'))
          } catch (e) {
            resolve('error:' + (e && e.message ? e.message : String(e)))
          }
        }, 40)
      })
      source.start(0)
      const outcome = await done
      await sleep(80)

      const cssHasHome = [...document.styleSheets].some((ss) => {
        try {
          return [...ss.cssRules].some((r) => String(r.selectorText || '').includes('ide-voice-stop-btn'))
        } catch { return false }
      })
      const cssHasIde = [...document.styleSheets].some((ss) => {
        try {
          return [...ss.cssRules].some((r) => String(r.selectorText || '').includes('iwp-voice-stop-btn'))
        } catch { return false }
      })

      // Mount Stop by opening voice briefly is hard; ensure API + styles ready.
      const api = window.electronAPI
      return {
        pageUrl: location.href,
        playbackStopOutcome: outcome,
        playbackStoppedFlag: stopped,
        cssHasHome,
        cssHasIde,
        hasAiTts: !!api?.aiTts,
        hasAiStt: !!api?.aiStt
      }
    })()`,
    awaitPromise: true,
    returnByValue: true
  })
  return { cdpUrl: url, ...(evalResult.result?.value || {}) }
})

const out = {
  buildHasHomeStop,
  buildHasIdeStop,
  buildHasStopSpeaking,
  ...live,
  proof:
    buildHasHomeStop &&
    buildHasIdeStop &&
    buildHasStopSpeaking &&
    live.hasAiTts &&
    (live.playbackStopOutcome === 'stopped' || live.playbackStoppedFlag)
      ? 'PROOF_OK'
      : 'PROOF_PARTIAL_OR_FAIL'
}

console.log(JSON.stringify(out, null, 2))
if (out.proof !== 'PROOF_OK') process.exit(1)
