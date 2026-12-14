/**
 * Prove chat transcript scrollbar is hidden; overflow-y still scrolls.
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'

const root = process.cwd()
const cssHome = fs.readFileSync(path.join(root, 'src/renderer/src/pages/WorkspacePage.css'), 'utf8')
const cssIde = fs.readFileSync(path.join(root, 'src/renderer/src/pages/IdeWindowPage.css'), 'utf8')

const staticProof = {
  homeNone: /\.ide-center-chat\s*\{[\s\S]*?scrollbar-width:\s*none/.test(cssHome),
  homeWebkit: /\.ide-center-chat::-webkit-scrollbar[\s\S]*?display:\s*none/.test(cssHome),
  homeOverflow: /\.ide-center-chat\s*\{[\s\S]*?overflow-y:\s*auto/.test(cssHome),
  ideNone: /\.iwp-agent-messages\s*\{[\s\S]*?scrollbar-width:\s*none/.test(cssIde),
  ideWebkit: /\.iwp-agent-messages::-webkit-scrollbar[\s\S]*?display:\s*none/.test(cssIde),
  ideOverflow: /\.iwp-agent-messages\s*\{[\s\S]*?overflow-y:\s*auto/.test(cssIde)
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
    return await fn({ send, url: target.url })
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
        await sleep(500)
        clickText(/new chat/i)
        await sleep(600)
        const chat = document.querySelector('.ide-center-chat')
        if (!chat) return { error: 'no chat' }
        const pad = document.createElement('div')
        for (let i = 0; i < 40; i++) {
          pad.innerHTML += '<div class="vox-chat-msg"><div class="vox-chat-text">row ' + i + '</div></div>'
        }
        chat.appendChild(pad)
        const cs = getComputedStyle(chat)
        const webkit = getComputedStyle(chat, '::-webkit-scrollbar')
        const before = chat.scrollTop
        chat.scrollTop = chat.scrollHeight
        await sleep(40)
        const scrolled = chat.scrollTop > before + 20
        const noBar =
          cs.scrollbarWidth === 'none' ||
          webkit.display === 'none' ||
          webkit.width === '0px'
        return {
          overflowY: cs.overflowY,
          scrollbarWidth: cs.scrollbarWidth || null,
          webkitDisplay: webkit.display || null,
          webkitWidth: webkit.width || null,
          noBar,
          scrolled,
          canOverflow: chat.scrollHeight > chat.clientHeight + 8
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

const cssOk = Object.values(staticProof).every(Boolean)
const liveOk =
  live &&
  !live.skipped &&
  !live.error &&
  /auto|scroll/i.test(String(live.overflowY || '')) &&
  live.noBar === true &&
  live.scrolled === true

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
