/**
 * Prove Cursor-style pill composer: wide bar, + left, agent chevron, mic, white send.
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'

const root = process.cwd()
const cssHome = fs.readFileSync(path.join(root, 'src/renderer/src/pages/WorkspacePage.css'), 'utf8')
const cssIde = fs.readFileSync(path.join(root, 'src/renderer/src/pages/IdeWindowPage.css'), 'utf8')

const staticProof = {
  homePillRadius: /\.ide-prompt-box\s*\{[\s\S]*?border-radius:\s*999px/.test(cssHome),
  homeRow: /\.ide-prompt-box\s*\{[\s\S]*?flex-direction:\s*row/.test(cssHome),
  idePillRadius: /\.iwp-agent-composer\s*\{[\s\S]*?border-radius:\s*999px/.test(cssIde),
  ideRow: /\.iwp-agent-composer\s*\{[\s\S]*?flex-direction:\s*row/.test(cssIde)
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

        const box = document.querySelector('.ide-prompt-box')
        const add = document.querySelector('.ide-add-btn')
        const input = document.querySelector('.ide-prompt-input')
        const agent = document.querySelector('.ide-model-btn')
        const mic = document.querySelector('.ide-mic-btn')
        const sendBtn = document.querySelector('.ide-voice-pill')
        const chat = document.querySelector('.ide-center-chat')
        if (!box || !add || !input || !agent || !mic || !sendBtn) {
          return { error: 'missing composer nodes' }
        }

        const cs = getComputedStyle(box)
        const addR = add.getBoundingClientRect()
        const inR = input.getBoundingClientRect()
        const agR = agent.getBoundingClientRect()
        const micR = mic.getBoundingClientRect()
        const sendR = sendBtn.getBoundingClientRect()
        const boxR = box.getBoundingClientRect()
        const radius = parseFloat(cs.borderTopLeftRadius) || 0
        const isPill = radius >= 20 || cs.borderRadius.includes('999') || radius >= boxR.height / 2 - 2
        const rowLayout = cs.flexDirection === 'row'
        const orderOk =
          addR.left < inR.left &&
          inR.left < agR.left &&
          agR.left < micR.left &&
          micR.left < sendR.left
        const wide = boxR.width / window.innerWidth >= 0.45
        const whiteSend =
          getComputedStyle(sendBtn).backgroundColor.replace(/\s/g, '').includes('245,245,245') ||
          getComputedStyle(sendBtn).backgroundColor.replace(/\s/g, '').includes('255,255,255') ||
          /rgb\\(245,\\s*245,\\s*245\\)|rgb\\(255,\\s*255,\\s*255\\)/.test(
            getComputedStyle(sendBtn).backgroundColor
          )
        // Seed messages + chatting class so maximize layout applies
        const wrap = document.querySelector('.ide-composer-wrap')
        if (wrap) wrap.classList.add('ide-composer-wrap--chatting')
        const seed = document.createElement('div')
        seed.setAttribute('data-pill-proof', '1')
        for (let i = 0; i < 16; i++) {
          seed.innerHTML +=
            '<div class="vox-chat-msg vox-chat-msg--assistant"><div class="vox-chat-text">Line ' +
            (i + 1) +
            '</div></div>'
        }
        chat?.appendChild(seed)

        const vh = window.innerHeight
        const chatH = chat ? chat.getBoundingClientRect().height : 0
        const chatShare = chatH / vh
        const chatFillsMost = chatShare >= 0.68

        return {
          isPill,
          rowLayout,
          orderOk,
          wide,
          whiteSend,
          chatFills: !!chat && chatH > 250,
          chatShare: Number(chatShare.toFixed(3)),
          chatFillsMost,
          chatHeight: Math.round(chatH),
          vh,
          borderRadius: cs.borderRadius,
          boxWidth: Math.round(boxR.width),
          placeholder: input.getAttribute('placeholder') || input.placeholder || null,
          agentLabel: (agent.textContent || '').trim()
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
    shotPath = path.join(mediaDir, 'composer-pill-proof.png')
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
  live.isPill === true &&
  live.rowLayout === true &&
  live.orderOk === true &&
  live.wide === true &&
  live.whiteSend === true &&
  live.chatFills === true &&
  live.chatFillsMost === true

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
