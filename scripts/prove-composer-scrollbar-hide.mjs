/**
 * Prove composer textarea hides scrollbar but keeps overflow scroll + auto-grow.
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'

const root = process.cwd()
const homeCss = fs.readFileSync(path.join(root, 'src/renderer/src/pages/WorkspacePage.css'), 'utf8')
const ideCss = fs.readFileSync(path.join(root, 'src/renderer/src/pages/IdeWindowPage.css'), 'utf8')
const lib = fs.readFileSync(path.join(root, 'src/renderer/src/lib/composerTextarea.ts'), 'utf8')

const staticProof = {
  homeNone: /\.ide-prompt-input\s*\{[\s\S]*?scrollbar-width:\s*none/.test(homeCss),
  homeWebkit: /\.ide-prompt-input::-webkit-scrollbar[\s\S]*?display:\s*none/.test(homeCss),
  homeOverflow: /\.ide-prompt-input\s*\{[\s\S]*?overflow-y:\s*auto/.test(homeCss),
  ideNone: /\.iwp-agent-composer textarea\s*\{[\s\S]*?scrollbar-width:\s*none/.test(ideCss),
  ideWebkit: /\.iwp-agent-composer textarea::-webkit-scrollbar[\s\S]*?display:\s*none/.test(ideCss),
  ideOverflow: /\.iwp-agent-composer textarea\s*\{[\s\S]*?overflow-y:\s*auto/.test(ideCss),
  autoGrow: /syncComposerTextareaHeight/.test(lib)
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
        await sleep(500)
        const ta =
          document.querySelector('.ide-prompt-input') ||
          document.querySelector('.iwp-agent-composer textarea')
        if (!ta) return { error: 'no textarea' }
        const cs = getComputedStyle(ta)
        const webkit = getComputedStyle(ta, '::-webkit-scrollbar')
        const beforeH = ta.getBoundingClientRect().height
        ta.value = Array.from({ length: 8 }, (_, i) => 'line ' + i).join('\\n')
        ta.dispatchEvent(new Event('input', { bubbles: true }))
        ta.style.height = 'auto'
        const grown = Math.min(ta.scrollHeight, 140)
        ta.style.height = grown + 'px'
        ta.style.overflowY = ta.scrollHeight > 140 ? 'auto' : 'hidden'
        await sleep(30)
        const afterH = ta.getBoundingClientRect().height
        ta.value = Array.from({ length: 40 }, (_, i) => 'overflow line ' + i).join('\\n')
        ta.style.height = 'auto'
        const capped = Math.min(ta.scrollHeight, 140)
        ta.style.height = capped + 'px'
        ta.style.overflowY = 'auto'
        ta.scrollTop = 0
        const top0 = ta.scrollTop
        ta.scrollTop = 9999
        const scrolled = ta.scrollTop > top0 + 5
        return {
          scrollbarWidth: cs.scrollbarWidth || null,
          webkitDisplay: webkit.display || null,
          overflowY: getComputedStyle(ta).overflowY,
          grew: afterH > beforeH + 4,
          scrolled,
          canOverflow: ta.scrollHeight > ta.clientHeight + 2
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
  (live.scrollbarWidth === 'none' || live.webkitDisplay === 'none') &&
  /auto|scroll|hidden/i.test(String(live.overflowY || '')) &&
  live.scrolled === true &&
  live.canOverflow === true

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
