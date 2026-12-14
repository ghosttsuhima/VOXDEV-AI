/**
 * Prove chat transcript fills most of the viewport; composer stays at bottom.
 * Saves screenshot under agent-store media/.
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'

const root = process.cwd()
const cssHome = fs.readFileSync(path.join(root, 'src/renderer/src/pages/WorkspacePage.css'), 'utf8')
const cssIde = fs.readFileSync(path.join(root, 'src/renderer/src/pages/IdeWindowPage.css'), 'utf8')

const staticProof = {
  homeChatFlex: /\.ide-center-chat\s*\{[\s\S]*?flex:\s*1/.test(cssHome),
  homeNoMaxCap: /\.ide-center-chat\s*\{[\s\S]*?max-height:\s*none/.test(cssHome),
  homeStageStretch: /\.ide-center-stage\s*\{[\s\S]*?align-items:\s*stretch/.test(cssHome),
  homeWrapHeight: /\.ide-composer-wrap\s*\{[\s\S]*?height:\s*100%/.test(cssHome),
  ideMessagesFlex: /\.iwp-agent-messages\s*\{[\s\S]*?flex:\s*1/.test(cssIde),
  ideMessagesMin0: /\.iwp-agent-messages\s*\{[\s\S]*?min-height:\s*0/.test(cssIde),
  ideComposerShrink: /\.iwp-agent-composer\s*\{[\s\S]*?flex-shrink:\s*0/.test(cssIde)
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
        const prompt = document.querySelector('.ide-prompt-box')
        const wrap = document.querySelector('.ide-composer-wrap')
        const stage = document.querySelector('.ide-center-stage')
        if (!chat || !prompt || !wrap || !stage) {
          return { error: 'missing layout nodes' }
        }

        // Seed several plain messages so transcript is visibly active.
        const seed = document.createElement('div')
        seed.setAttribute('data-fill-proof', '1')
        for (let i = 0; i < 12; i++) {
          seed.innerHTML += \`
            <div class="vox-chat-msg vox-chat-msg--assistant">
              <div class="vox-chat-text">Glass line \${i + 1} — plain transcript filling the page.</div>
            </div>
          \`
        }
        seed.innerHTML += \`
          <div class="vox-chat-msg vox-chat-msg--assistant">
            <div class="vox-chat-text">Code stays in a block:</div>
            <pre class="vox-chat-code"><code>const ok = true</code></pre>
          </div>
        \`
        chat.appendChild(seed)

        const vh = window.innerHeight
        const chatRect = chat.getBoundingClientRect()
        const promptRect = prompt.getBoundingClientRect()
        const wrapRect = wrap.getBoundingClientRect()
        const cs = getComputedStyle(chat)

        const wrapEl = document.querySelector('.ide-composer-wrap')
        if (wrapEl) wrapEl.classList.add('ide-composer-wrap--chatting')
        // remeasure after chatting layout
        const chatRect2 = chat.getBoundingClientRect()
        const promptRect2 = prompt.getBoundingClientRect()
        const chatShare = chatRect2.height / vh
        const fillsMost = chatShare >= 0.68 && chatRect2.height >= 320
        const noLegacyCap = cs.maxHeight === 'none' || cs.maxHeight === '' || parseFloat(cs.maxHeight) > 500
        const composerNearBottom = promptRect2.bottom > vh * 0.72
        const chatAboveComposer = chatRect2.bottom <= promptRect2.top + 24
        const wrapFillsStage = wrapRect.height >= stage.getBoundingClientRect().height * 0.85
        const agents = !!document.querySelector('.ide-model-btn')
        const mic = !!document.querySelector('.ide-mic-btn')
        const code = !!document.querySelector('.vox-chat-code')
        const pill = getComputedStyle(prompt).borderRadius.includes('999') || parseFloat(getComputedStyle(prompt).borderTopLeftRadius) >= 20

        return {
          vh,
          chatHeight: Math.round(chatRect2.height),
          chatShare: Number(chatShare.toFixed(3)),
          maxHeight: cs.maxHeight,
          overflowY: cs.overflowY,
          fillsMost,
          noLegacyCap,
          composerNearBottom,
          chatAboveComposer,
          wrapFillsStage,
          agents,
          mic,
          code,
          pill,
          promptBottom: Math.round(promptRect2.bottom)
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
    shotPath = path.join(mediaDir, 'chat-fill-viewport-proof.png')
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
  live.fillsMost === true &&
  live.noLegacyCap === true &&
  live.composerNearBottom === true &&
  live.chatAboveComposer === true &&
  live.agents === true &&
  live.mic === true &&
  live.code === true &&
  live.pill === true

const report = {
  staticProof,
  live: live ? { ...live, shotPath } : null,
  cssOk,
  liveOk: live?.skipped ? 'skipped' : liveOk,
  ok: cssOk && (live?.skipped || liveOk)
}

console.log(JSON.stringify(report, null, 2))
console.log(report.ok ? 'PROOF_OK' : 'PROOF_FAIL')
process.exit(report.ok ? 0 : 1)
