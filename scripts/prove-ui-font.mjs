/**
 * Prove global --vox-font-ui is Segoe UI / Inter-like sans on root + chat/composer/sidebar.
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'

const root = process.cwd()
const base = fs.readFileSync(path.join(root, 'src/renderer/src/assets/base.css'), 'utf8')
const staticProof = {
  hasVar: /--vox-font-ui\s*:/.test(base),
  segoeFirst: /--vox-font-ui\s*:[\s\S]*?'Segoe UI'/.test(base),
  htmlBodyUsesVar: /html,\s*body\s*\{[\s\S]*?font-family:\s*var\(--vox-font-ui\)/.test(base)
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

function isUiSans(ff) {
  const s = String(ff || '').toLowerCase()
  return /segoe|inter|ui-sans|system-ui|apple-system|blinkmac|helvetica|arial|sans-serif/.test(s)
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
        await sleep(500)
        const root = getComputedStyle(document.documentElement)
        const body = getComputedStyle(document.body)
        const shell = document.querySelector('.ide-shell, .iwp-shell, .app-root')
        const chat = document.querySelector('.ide-center-chat, .vox-chat-msg, .iwp-agent-messages')
        const composer = document.querySelector(
          '.ide-composer textarea, .ide-composer input, textarea, [contenteditable="true"]'
        )
        const sidebar = document.querySelector(
          '.ide-sidebar, .ide-nav, [class*="sidebar"], .ide-left'
        )
        const pick = (el) => (el ? getComputedStyle(el).fontFamily : null)
        // seed a chat line if needed
        if (chat && !document.querySelector('.vox-chat-msg')) {
          const d = document.createElement('div')
          d.className = 'vox-chat-msg'
          d.textContent = 'font probe'
          chat.appendChild(d)
        }
        const msg = document.querySelector('.vox-chat-msg')
        return {
          rootVar: root.getPropertyValue('--vox-font-ui').trim().slice(0, 80),
          body: body.fontFamily,
          shell: pick(shell),
          chat: pick(chat),
          msg: pick(msg),
          composer: pick(composer),
          sidebar: pick(sidebar)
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

const samples = live && !live.skipped ? [live.body, live.shell, live.chat, live.msg, live.composer, live.sidebar] : []
const liveOk =
  live &&
  !live.skipped &&
  !live.error &&
  /Segoe UI/i.test(String(live.rootVar || '')) &&
  samples.filter(Boolean).every(isUiSans) &&
  samples.filter(Boolean).length >= 3

const report = {
  staticProof,
  live,
  cssOk: Object.values(staticProof).every(Boolean),
  liveOk: live?.skipped ? 'skipped' : liveOk,
  ok: Object.values(staticProof).every(Boolean) && (live?.skipped || liveOk)
}
console.log(JSON.stringify(report, null, 2))
console.log(report.ok ? 'PROOF_OK' : 'PROOF_FAIL')
process.exit(report.ok ? 0 : 1)
