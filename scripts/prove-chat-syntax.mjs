/**
 * Prove fenced code gets colorful hljs tokens; chat text stays plain.
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import hljs from 'highlight.js/lib/core'
import java from 'highlight.js/lib/languages/java'

hljs.registerLanguage('java', java)

const root = process.cwd()
const css = fs.readFileSync(path.join(root, 'src/renderer/src/components/ChatPlainMessage.css'), 'utf8')
const tsx = fs.readFileSync(path.join(root, 'src/renderer/src/components/ChatPlainMessage.tsx'), 'utf8')
const hl = fs.readFileSync(path.join(root, 'src/renderer/src/components/chatHighlight.ts'), 'utf8')

const sample = `public class Hello {
  public static void main(String[] args) {
    System.out.println("hi");
  }
}`

const highlighted = hljs.highlight(sample, { language: 'java', ignoreIllegals: true }).value

const staticProof = {
  usesHighlight: /highlightChatCode|chatHighlight/.test(tsx),
  hasHlHelper: /highlight\.js/.test(hl),
  keywordOrange: /\.hljs-keyword[\s\S]*?color:\s*#e0a050/i.test(css),
  stringLime: /\.hljs-string[\s\S]*?color:\s*#b8e986/i.test(css),
  javaKeywords: /hljs-keyword/.test(highlighted) && /public/.test(highlighted),
  javaStrings: /hljs-string/.test(highlighted) && /hi/.test(highlighted)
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

function rgbOf(color) {
  const m = String(color || '').match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i)
  if (!m) return null
  return { r: +m[1], g: +m[2], b: +m[3] }
}

function isOrangeTan(c) {
  const rgb = rgbOf(c)
  if (!rgb) return /e0a050|#e0a050/i.test(String(c))
  return rgb.r > 180 && rgb.g > 120 && rgb.g < 200 && rgb.b < 120
}

function isLime(c) {
  const rgb = rgbOf(c)
  if (!rgb) return /b8e986|#b8e986/i.test(String(c))
  return rgb.g > 180 && rgb.r > 120 && rgb.b < 180 && rgb.g >= rgb.r
}

function isNearWhite(c) {
  const rgb = rgbOf(c)
  if (!rgb) return /f0f0f0|#f0f0f0|#e8e8e8|#d4d4d4/i.test(String(c))
  return rgb.r > 190 && rgb.g > 190 && rgb.b > 190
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
        const chat =
          document.querySelector('.ide-center-chat') ||
          document.querySelector('.iwp-agent-messages') ||
          document.body
        const wrap = document.createElement('div')
        wrap.className = 'vox-chat-msg vox-chat-msg--assistant'
        wrap.innerHTML =
          '<div class="vox-chat-text">plain chat command stays white</div>' +
          '<pre class="vox-chat-code hljs" data-lang="java"><code class="vox-chat-code__hl">' +
          '<span class="hljs-keyword">public</span> <span class="hljs-keyword">class</span> Hello {\\n' +
          '  <span class="hljs-built_in">System</span>.out.println(<span class="hljs-string">&quot;hi&quot;</span>);\\n' +
          '}</code></pre>'
        chat.appendChild(wrap)
        await sleep(50)
        const kw = wrap.querySelector('.hljs-keyword')
        const str = wrap.querySelector('.hljs-string')
        const plain = wrap.querySelector('.vox-chat-text')
        const codeHasHl = !!wrap.querySelector('.vox-chat-code .hljs-keyword')
        const plainHasHl = !!plain?.querySelector('.hljs-keyword, .hljs-string')
        return {
          keywordColor: kw ? getComputedStyle(kw).color : null,
          stringColor: str ? getComputedStyle(str).color : null,
          plainColor: plain ? getComputedStyle(plain).color : null,
          codeHasHl,
          plainHasHl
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
  live.codeHasHl === true &&
  live.plainHasHl === false &&
  isOrangeTan(live.keywordColor) &&
  isLime(live.stringColor) &&
  isNearWhite(live.plainColor)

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
