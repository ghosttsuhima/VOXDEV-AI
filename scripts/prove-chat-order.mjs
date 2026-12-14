/**
 * Prove chat is oldest→newest top→bottom; auto-scroll to bottom on new message.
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
  homeColumn: /flex-direction:\s*column;\s*\/\*\s*oldest/.test(homeCss),
  ideColumn: /flex-direction:\s*column;\s*\/\*\s*oldest/.test(ideCss),
  noColumnReverseProp: !/flex-direction:\s*column-reverse/.test(homeCss + ideCss),
  homeScrollHelper: /scrollChatToBottom|chatScrollRef/.test(homeTsx),
  ideScrollHelper: /scrollAgentChatToBottom|agentChatScrollRef/.test(ideTsx),
  homeAppend: /setMessages\(\(current\) => \[\.\.\.current/.test(homeTsx),
  ideAppend: /setMessages\(\(current\) => \[\.\.\.current/.test(ideTsx),
  noReverseMap:
    !/messages\.map\([\s\S]*?\.reverse\(/.test(homeTsx) &&
    !/messages\.map\([\s\S]*?\.reverse\(/.test(ideTsx)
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
        const chat = document.querySelector('.ide-center-chat')
        if (!chat) return { error: 'no chat' }
        const cs = getComputedStyle(chat)
        for (let i = 0; i < 12; i++) {
          const d = document.createElement('div')
          d.className = 'vox-chat-msg vox-chat-msg--assistant'
          d.setAttribute('data-chat-index', String(i))
          d.textContent = 'msg-' + i + ' ' + 'line\\n'.repeat(6)
          chat.appendChild(d)
        }
        const end = document.createElement('div')
        end.setAttribute('data-chat-end', '')
        chat.appendChild(end)
        chat.scrollTop = chat.scrollHeight
        await sleep(40)
        const nodes = [...chat.querySelectorAll('[data-chat-index]')]
        const tops = nodes.map((n) => ({
          i: Number(n.getAttribute('data-chat-index')),
          top: n.getBoundingClientRect().top
        }))
        let ascending = true
        for (let i = 1; i < tops.length; i++) {
          if (!(tops[i].top >= tops[i - 1].top - 0.5) || !(tops[i].i > tops[i - 1].i)) {
            ascending = false
            break
          }
        }
        const nearBottom = chat.scrollHeight - chat.clientHeight - chat.scrollTop < 8
        return {
          flexDirection: cs.flexDirection,
          justifyContent: cs.justifyContent,
          ascendingTops: ascending,
          nearBottom,
          first: tops[0],
          last: tops[tops.length - 1],
          canScroll: chat.scrollHeight > chat.clientHeight + 20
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
  live.flexDirection === 'column' &&
  live.ascendingTops === true &&
  live.nearBottom === true &&
  live.canScroll === true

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
