/**
 * Live Auto proof over CDP. Never prints API keys.
 * Usage: node scripts/prove-auto-live.mjs [classify|handoff]
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'

const mode = process.argv[2] === 'handoff' ? 'handoff' : 'classify'
const shotPath = process.argv[3] || ''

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
  const send = (method, params = {}, timeoutMs = 120000) => {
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

const question =
  mode === 'handoff'
    ? 'Write a TypeScript debounce function'
    : 'Write a TypeScript debounce function'

const result = await withCdp(async ({ send }) => {
  await send('Runtime.enable')
  await send('Page.enable')
  const run = await send(
    'Runtime.evaluate',
    {
      expression: `(async () => {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
        const clickText = (re) => {
          const el = [...document.querySelectorAll('button,a')].find((b) => re.test((b.textContent || '').trim()))
          if (el) el.click()
          return !!el
        }
        clickText(/private offline|continue in private|offline mode/i)
        await sleep(800)
        clickText(/^new chat$/i)
        await sleep(500)

        const snap = await window.electronAPI.aiSettingsGet()
        const agents = (snap.agents || []).map((a) => ({ name: a.name, provider: a.provider, model: a.model || null }))

        const modelBtn = document.querySelector('.ide-model-btn, .iwp-model-btn')
        if (modelBtn) modelBtn.click()
        await sleep(300)
        const modelRow = [...document.querySelectorAll('button')].find((b) => (b.textContent || '').includes('Model'))
        if (modelRow) modelRow.click()
        await sleep(300)
        const autoOpt = [...document.querySelectorAll('button')].find((b) => (b.textContent || '').trim() === 'Auto' || ((b.textContent || '').includes('Auto') && b.getAttribute('role') === 'option'))
        if (autoOpt) autoOpt.click()
        await sleep(400)
        await window.electronAPI.aiSettingsSetModel({ model: 'Auto' })

        const ask = await window.electronAPI.aiAsk({
          question: ${JSON.stringify(question)},
          file: null,
          model: 'Auto'
        })

        const textarea = document.querySelector('.ide-prompt-input, .iwp-agent-composer textarea, textarea')
        if (textarea) {
          textarea.focus()
          const proto = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')
          proto.set.call(textarea, ${JSON.stringify(question)})
          textarea.dispatchEvent(new Event('input', { bubbles: true }))
          textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
        }
        const started = Date.now()
        let uiNote = ''
        while (Date.now() - started < 90000) {
          const notes = [...document.querySelectorAll('p,div,span,li')].map((el) => (el.textContent || '').trim())
          uiNote = notes.find((text) => /^Auto → /.test(text)) || ''
          if (uiNote) break
          await sleep(400)
        }

        return {
          agentCount: agents.length,
          agents,
          askOk: !!ask?.ok,
          askError: ask?.ok ? null : ask?.error || 'ask failed',
          autoRoute: ask?.autoRoute || null,
          autoAgent: ask?.autoAgent ? { name: ask.autoAgent.name, model: ask.autoAgent.model, provider: ask.autoAgent.provider } : null,
          replyPreview: ask?.ok ? String(ask.text || '').slice(0, 80) : null,
          picker: (document.querySelector('.ide-model-btn, .iwp-model-btn')?.textContent || '').trim(),
          uiNote
        }
      })()`,
      awaitPromise: true,
      returnByValue: true
    },
    120000
  )
  if (run.exceptionDetails) {
    throw new Error(run.exceptionDetails.text || 'evaluate failed')
  }
  const value = run.result?.value
  if (shotPath) {
    const shot = await send('Page.captureScreenshot', { format: 'png' })
    fs.mkdirSync(path.dirname(shotPath), { recursive: true })
    fs.writeFileSync(shotPath, Buffer.from(shot.data, 'base64'))
  }
  return value
})

console.log(JSON.stringify(result, null, 2))
if (!result?.askOk) {
  console.error('PROOF_FAIL')
  process.exit(1)
}
if (mode === 'classify' && !/^Auto → /.test(result.autoRoute || '')) {
  console.error('PROOF_FAIL classify route')
  process.exit(1)
}
if (mode === 'handoff' && !/^Auto → resumed by /.test(result.autoRoute || '')) {
  console.error('PROOF_FAIL handoff route')
  process.exit(1)
}
if ((result.agentCount || 0) < 13) {
  console.error('PROOF_FAIL agents dropped')
  process.exit(1)
}
console.log('PROOF_OK')
