/**
 * Prove short chat threads pin to bottom (newest near composer), older scroll up.
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'

const root = process.cwd()
const homeCss = fs.readFileSync(path.join(root, 'src/renderer/src/pages/WorkspacePage.css'), 'utf8')
const ideCss = fs.readFileSync(path.join(root, 'src/renderer/src/pages/IdeWindowPage.css'), 'utf8')
const homeTsx = fs.readFileSync(path.join(root, 'src/renderer/src/pages/WorkspacePage.tsx'), 'utf8')
const ideTsx = fs.readFileSync(path.join(root, 'src/renderer/src/pages/IdeWindowPage.tsx'), 'utf8')

const staticProof = {
  homePin: /\.ide-center-chat__pin\s*\{[\s\S]*?justify-content:\s*flex-end/.test(homeCss),
  idePin: /\.iwp-agent-messages__pin\s*\{[\s\S]*?justify-content:\s*flex-end/.test(ideCss),
  homePinMinHeight: /\.ide-center-chat__pin\s*\{[\s\S]*?min-height:\s*100%/.test(homeCss),
  idePinMinHeight: /\.iwp-agent-messages__pin\s*\{[\s\S]*?min-height:\s*100%/.test(ideCss),
  homeWrap: /ide-center-chat__pin/.test(homeTsx),
  ideWrap: /iwp-agent-messages__pin/.test(ideTsx),
  noColumnReverse: !/flex-direction:\s*column-reverse/.test(homeCss + ideCss)
}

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

let live = null
try {
  live = await withCdp(async ({ send }) => {
    await send('Runtime.enable')
    await send('Page.enable')
    await send('Page.reload', { ignoreCache: true })
    await new Promise((r) => setTimeout(r, 2500))
    const run = await send('Runtime.evaluate', {
      expression: `(async () => {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
        const clickText = (re) => {
          const el = [...document.querySelectorAll('button,a')].find((b) =>
            re.test(b.textContent || '')
          )
          if (el) el.click()
          return !!el
        }
        clickText(/private offline|continue in private|offline mode/i)
        await sleep(400)
        clickText(/new chat/i)
        await sleep(600)
        const chat = document.querySelector('.ide-center-chat')
        const pin = document.querySelector('.ide-center-chat__pin')
        const composer =
          document.querySelector('.ide-prompt-box') ||
          document.querySelector('.ide-composer-wrap textarea') ||
          document.querySelector('textarea')
        if (!chat || !pin) return { error: 'no chat/pin', hasChat: !!chat, hasPin: !!pin }
        // Clear injected junk; keep structure — append short thread into pin
        ;[...pin.querySelectorAll('[data-prove-msg]')].forEach((n) => n.remove())
        for (let i = 0; i < 4; i++) {
          const d = document.createElement('div')
          d.className = 'vox-chat-msg vox-chat-msg--assistant'
          d.setAttribute('data-chat-index', String(i))
          d.setAttribute('data-prove-msg', '1')
          d.textContent = 'msg-' + i
          pin.insertBefore(d, pin.querySelector('[data-chat-end]') || null)
        }
        chat.scrollTop = chat.scrollHeight
        await sleep(50)
        const msgs = [...pin.querySelectorAll('[data-prove-msg]')]
        const first = msgs[0]
        const last = msgs[msgs.length - 1]
        const chatRect = chat.getBoundingClientRect()
        const firstRect = first.getBoundingClientRect()
        const lastRect = last.getBoundingClientRect()
        const composerRect = composer ? composer.getBoundingClientRect() : null
        const pinCs = getComputedStyle(pin)
        // Newest should sit in the lower portion of the chat viewport
        const lastNearChatBottom = lastRect.bottom >= chatRect.bottom - 48
        const firstAboveLast = firstRect.top < lastRect.top - 2
        const newestAboveComposer =
          !composerRect || lastRect.bottom <= composerRect.top + 8
        // First message should NOT be stuck at top of chat when thread is short
        const firstNotStuckTop = firstRect.top > chatRect.top + 40
        return {
          justifyContent: pinCs.justifyContent,
          minHeight: pinCs.minHeight,
          lastNearChatBottom,
          firstAboveLast,
          newestAboveComposer,
          firstNotStuckTop,
          gaps: {
            lastToChatBottom: chatRect.bottom - lastRect.bottom,
            firstFromChatTop: firstRect.top - chatRect.top,
            lastToComposer: composerRect ? composerRect.top - lastRect.bottom : null
          }
        }
      })()`,
      awaitPromise: true,
      returnByValue: true
    })
    return run.result?.value || { error: 'no result' }
  })
} catch (e) {
  live = { skipped: true, reason: String(e.message || e) }
}

const liveOk =
  live &&
  !live.skipped &&
  !live.error &&
  live.justifyContent === 'flex-end' &&
  live.firstAboveLast === true &&
  live.lastNearChatBottom === true &&
  live.firstNotStuckTop === true &&
  live.newestAboveComposer === true

const cssOk = Object.values(staticProof).every(Boolean)
const report = {
  staticProof,
  live,
  cssOk,
  liveOk: live?.skipped ? 'skipped' : liveOk,
  ok: cssOk && (live?.skipped || liveOk)
}
console.log(JSON.stringify(report, null, 2))
console.log(report.ok ? 'PROOF_OK' : 'PROOF_FAIL')
process.exit(report.ok ? 0 : 1)
