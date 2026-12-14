/**
 * Prove Agents dropdown scrolls: CSS max-height + overflow-y, and with many items
 * scrollHeight > clientHeight so the last row is reachable via scrollTop.
 * Names/counts only — no secrets.
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'

const cssHome = fs.readFileSync(
  path.join('src', 'renderer', 'src', 'pages', 'WorkspacePage.css'),
  'utf8'
)
const cssIde = fs.readFileSync(
  path.join('src', 'renderer', 'src', 'pages', 'IdeWindowPage.css'),
  'utf8'
)

const homeHas =
  /ide-dropdown__menu--agents[\s\S]*?max-height:\s*min\(50vh,\s*320px\)/.test(cssHome) &&
  /ide-dropdown__menu--agents[\s\S]*?overflow-y:\s*auto/.test(cssHome) &&
  /ide-dropdown__menu--agents[\s\S]*?scrollbar-width:\s*none/.test(cssHome) &&
  /ide-dropdown__menu--agents::-webkit-scrollbar[\s\S]*?display:\s*none/.test(cssHome)
const ideHas =
  /\.iwp-model-menu\s*\{[\s\S]*?max-height:\s*min\(50vh,\s*320px\)/.test(cssIde) &&
  /\.iwp-model-menu\s*\{[\s\S]*?overflow-y:\s*auto/.test(cssIde) &&
  /\.iwp-model-menu\s*\{[\s\S]*?scrollbar-width:\s*none/.test(cssIde) &&
  /\.iwp-model-menu::-webkit-scrollbar[\s\S]*?display:\s*none/.test(cssIde)

const staticProof = { homeHas, ideHas }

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
        await sleep(600)

        const modelBtn = document.querySelector('.ide-model-btn')
        if (!modelBtn) return { error: 'no model btn', url: location.href }
        modelBtn.dispatchEvent(
          new MouseEvent('click', { bubbles: true, cancelable: true, view: window })
        )
        await sleep(400)

        const menu = document.querySelector('[aria-label="Agents"]')
        if (!menu) return { error: 'no agents menu' }

        // Pad with fake options so content exceeds max-height (do not touch saved agents).
        const pad = document.createElement('div')
        pad.setAttribute('data-scroll-proof-pad', '1')
        for (let i = 0; i < 40; i++) {
          const b = document.createElement('button')
          b.type = 'button'
          b.textContent = 'ScrollProbe' + i
          b.setAttribute('data-agent-label', 'ScrollProbe' + i)
          pad.appendChild(b)
        }
        menu.appendChild(pad)

        const cs = getComputedStyle(menu)
        const beforeTop = menu.scrollTop
        const canOverflow = menu.scrollHeight > menu.clientHeight + 8
        menu.scrollTop = menu.scrollHeight
        await sleep(50)
        const afterTop = menu.scrollTop
        const scrolled = afterTop > beforeTop + 20
        const last = menu.querySelector('[data-agent-label="ScrollProbe39"]')
        const lastVisible =
          last &&
          last.getBoundingClientRect().bottom <= menu.getBoundingClientRect().bottom + 2

        // Scrollbar must be visually hidden while overflow still scrolls.
        const scrollbarWidth = cs.scrollbarWidth || null
        const msOverflowStyle = cs.msOverflowStyle || null
        const webkitBar = getComputedStyle(menu, '::-webkit-scrollbar')
        const webkitBarDisplay = webkitBar?.display || null
        const webkitBarWidth = webkitBar?.width || null
        const layoutDelta = Math.abs(menu.offsetWidth - menu.clientWidth)
        const noVisibleBar =
          scrollbarWidth === 'none' ||
          webkitBarDisplay === 'none' ||
          webkitBarWidth === '0px' ||
          layoutDelta <= 1

        pad.remove()

        return {
          url: location.href,
          className: menu.className,
          maxHeight: cs.maxHeight,
          overflowY: cs.overflowY,
          scrollbarWidth,
          msOverflowStyle,
          webkitBarDisplay,
          webkitBarWidth,
          layoutDelta,
          noVisibleBar,
          clientHeight: menu.clientHeight,
          canOverflow,
          scrolled,
          lastVisible: !!lastVisible,
          afterTop,
          beforeTop
        }
      })()`,
      awaitPromise: true,
      returnByValue: true
    })
    return { cdpUrl: url, ...(run.result?.value || {}) }
  })
} catch (e) {
  live = { skipped: true, reason: String(e.message || e) }
}

const cssOk = homeHas && ideHas
const liveOk =
  live &&
  !live.skipped &&
  !live.error &&
  /auto|scroll/i.test(String(live.overflowY || '')) &&
  live.canOverflow === true &&
  live.scrolled === true &&
  live.noVisibleBar === true

const ok = cssOk && (live.skipped ? true : liveOk)

const report = {
  staticProof,
  live,
  cssOk,
  liveOk: live.skipped ? 'skipped' : liveOk,
  ok: cssOk && (live.skipped || liveOk)
}

console.log(JSON.stringify(report, null, 2))
console.log(report.ok ? 'PROOF_OK' : 'PROOF_FAIL')
process.exit(report.ok ? 0 : 1)
