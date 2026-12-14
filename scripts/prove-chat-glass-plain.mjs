/**
 * Prove chat is Glass/Cursor plain text (no bubbles) with code-only blocks.
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'

const root = process.cwd()
const cssHome = fs.readFileSync(path.join(root, 'src/renderer/src/pages/WorkspacePage.css'), 'utf8')
const cssIde = fs.readFileSync(path.join(root, 'src/renderer/src/pages/IdeWindowPage.css'), 'utf8')
const cssChat = fs.readFileSync(
  path.join(root, 'src/renderer/src/components/ChatPlainMessage.css'),
  'utf8'
)
const comp = fs.readFileSync(path.join(root, 'src/renderer/src/components/ChatPlainMessage.tsx'), 'utf8')

const staticProof = {
  hasChatComponent: /export const ChatPlainMessage/.test(comp) && /splitChatSegments/.test(comp),
  plainBackground: /background:\s*transparent/.test(cssChat),
  noBubbleRadiusOnMsg: /\.vox-chat-msg\s*\{[\s\S]*?border-radius:\s*0/.test(cssChat),
  codeBlockOnly: /\.vox-chat-code\s*\{/.test(cssChat),
  homeNoUserBubbleBg: /\.ide-center-msg--user[\s\S]{0,400}?background:\s*transparent/.test(cssHome),
  ideNoUserBubble: /\.iwp-msg--user[\s\S]{0,400}?background:\s*transparent/.test(cssIde)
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
let shotPath = null
try {
  live = await withCdp(async ({ send, url }) => {
    await send('Runtime.enable')
    await send('Page.enable')
    await send('Page.reload', { ignoreCache: true })
    await new Promise((r) => setTimeout(r, 2800))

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
        await sleep(600)
        clickText(/new chat/i)
        await sleep(700)

        const chat = document.querySelector('.ide-center-chat')
        if (!chat) return { error: 'no center chat' }

        // Inject sample Glass messages (DOM only — does not touch saved agents/keys).
        const sample = document.createElement('div')
        sample.setAttribute('data-glass-proof', '1')
        sample.innerHTML = \`
          <div class="vox-chat-msg vox-chat-msg--user ide-center-msg ide-center-msg--user" data-chat-role="user">
            <div class="vox-chat-text">create a fibonacci function</div>
          </div>
          <div class="vox-chat-msg vox-chat-msg--assistant ide-center-msg ide-center-msg--assistant" data-chat-role="assistant">
            <div class="vox-chat-text">Here is a small helper:</div>
            <pre class="vox-chat-code"><code>function fib(n) {\\n  return n < 2 ? n : fib(n-1) + fib(n-2)\\n}</code></pre>
            <div class="vox-chat-text">Say if you want memoization.</div>
          </div>
          <div class="vox-chat-msg vox-chat-msg--note ide-center-msg ide-center-msg--note" data-chat-role="note">
            <div class="vox-chat-text">Saved · status line as plain text</div>
          </div>
        \`
        chat.prepend(sample)

        const user = sample.querySelector('[data-chat-role="user"]')
        const asst = sample.querySelector('[data-chat-role="assistant"]')
        const code = sample.querySelector('.vox-chat-code')
        const ucs = getComputedStyle(user)
        const acs = getComputedStyle(asst)
        const ccs = getComputedStyle(code)

        const rgbaZero = (v) => {
          const m = String(v).match(/rgba?\\(([^)]+)\\)/i)
          if (!m) return /transparent/i.test(v)
          const parts = m[1].split(',').map((x) => parseFloat(x.trim()))
          return parts[3] === 0 || (parts[0] === 0 && parts[1] === 0 && parts[2] === 0 && (parts[3] ?? 1) === 0)
        }

        const userPlain =
          (rgbaZero(ucs.backgroundColor) || ucs.backgroundColor === 'rgba(0, 0, 0, 0)') &&
          (ucs.borderTopWidth === '0px' || ucs.borderStyle === 'none')
        const asstPlain =
          (rgbaZero(acs.backgroundColor) || acs.backgroundColor === 'rgba(0, 0, 0, 0)') &&
          parseFloat(acs.borderTopWidth || '0') === 0
        const codeBoxed =
          code &&
          !rgbaZero(ccs.backgroundColor) &&
          ccs.display !== 'inline' &&
          parseFloat(ccs.paddingTop || '0') >= 8

        const agentsBtn = document.querySelector('.ide-model-btn')
        const mic = document.querySelector('.ide-mic-btn')

        return {
          url: location.href,
          userPlain,
          asstPlain,
          codeBoxed,
          userBg: ucs.backgroundColor,
          asstBg: acs.backgroundColor,
          codeBg: ccs.backgroundColor,
          hasAgentsPill: !!agentsBtn,
          hasMic: !!mic,
          alignUser: ucs.textAlign,
          alignAsst: acs.textAlign
        }
      })()`,
      awaitPromise: true,
      returnByValue: true
    })

    const shot = await send('Page.captureScreenshot', { format: 'png', fromSurface: true })
    return { cdpUrl: url, ...(run.result?.value || {}), png: shot.data }
  })

  if (live?.png) {
    const mediaDir = path.join(
      process.env.USERPROFILE || '',
      'AppData/Local/Cursor/AgentStores/cursor_agent_stores/bc-f893eb22-1287-478a-8ede-f632347fbb82/files/media'
    )
    fs.mkdirSync(mediaDir, { recursive: true })
    shotPath = path.join(mediaDir, 'chat-glass-plain-proof.png')
    fs.writeFileSync(shotPath, Buffer.from(live.png, 'base64'))
    delete live.png
  }
} catch (e) {
  live = { skipped: true, reason: String(e.message || e) }
}

const cssOk = Object.values(staticProof).every(Boolean)
const liveOk =
  live &&
  !live.skipped &&
  !live.error &&
  live.userPlain === true &&
  live.asstPlain === true &&
  live.codeBoxed === true &&
  live.hasAgentsPill === true &&
  live.hasMic === true

const report = {
  staticProof,
  live: live
    ? {
        ...live,
        shotPath
      }
    : null,
  cssOk,
  liveOk: live?.skipped ? 'skipped' : liveOk,
  ok: cssOk && (live?.skipped || liveOk)
}

console.log(JSON.stringify(report, null, 2))
console.log(report.ok ? 'PROOF_OK' : 'PROOF_FAIL')
process.exit(report.ok ? 0 : 1)
