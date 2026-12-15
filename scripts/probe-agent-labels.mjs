import http from 'node:http'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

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
  console.log(
    'targets',
    pages.map((t) => t.url)
  )
  const target = pages.find((t) => /index\.html|localhost:5173|file:/.test(String(t.url))) || pages[0]
  if (!target?.webSocketDebuggerUrl) throw new Error('no CDP page target')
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
  const send = (method, params = {}, timeoutMs = 45000) => {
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

const configPath = join(process.env.APPDATA || '', 'voxdev-ai', 'ai-settings', 'config.json')
const before = JSON.parse(readFileSync(configPath, 'utf8'))
const next = {
  ...before,
  provider: before.provider === 'google' ? 'google' : 'groq',
  model: 'Auto',
  agentLabels: {
    groq: 'ProofGroqAgent',
    google: 'ProofGoogleAgent'
  }
}
writeFileSync(configPath, JSON.stringify(next, null, 2), 'utf8')
console.log('wrote config agentLabels', next.agentLabels)

const result = await withCdp(async ({ send, url }) => {
  console.log('cdp url', url)
  await send('Runtime.enable')
  await send('Page.enable')
  await send('Page.reload', { ignoreCache: true })
  await new Promise((r) => setTimeout(r, 2500))

  const enter = await send('Runtime.evaluate', {
    expression: `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
      const clickText = (re) => {
        const el = [...document.querySelectorAll('button,a')].find((b) => re.test(b.textContent || ''))
        if (el) el.click()
        return !!(el && (el.textContent || '').trim())
      }
      // Offline / workspace entry
      clickText(/private offline|continue in private|offline mode/i)
      await sleep(800)
      clickText(/new chat/i)
      await sleep(800)
      return {
        hasModelBtn: !!document.querySelector('.ide-model-btn'),
        hasKeyForm: !!document.querySelector('.ide-center-keyform'),
        snippet: (document.body?.innerText || '').slice(0, 400)
      }
    })()`,
    awaitPromise: true,
    returnByValue: true
  })

  const snapEval = await send('Runtime.evaluate', {
    expression: `(async () => {
      const snap = await window.electronAPI?.aiSettingsGet?.()
      return snap
        ? {
            provider: snap.provider,
            hasGroqKey: snap.hasGroqKey,
            hasGoogleKey: snap.hasGoogleKey,
            agentLabels: snap.agentLabels || null
          }
        : { error: 'no electronAPI.aiSettingsGet' }
    })()`,
    awaitPromise: true,
    returnByValue: true
  })

  const openMenu = await send('Runtime.evaluate', {
    expression: `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
      const clickText = (re) => {
        const el = [...document.querySelectorAll('button,a')].find((b) => re.test(b.textContent || ''))
        if (el) el.click()
        return !!el
      }
      clickText(/private offline|continue in private|offline mode/i)
      await sleep(500)
      clickText(/new chat/i)
      await sleep(700)
      let modelBtn = document.querySelector('.ide-model-btn')
      if (!modelBtn) {
        clickText(/new chat/i)
        await sleep(700)
        modelBtn = document.querySelector('.ide-model-btn')
      }
      if (!modelBtn) {
        return {
          error: 'no model btn',
          selected: null,
          items: [],
          snippet: (document.body?.innerText || '').slice(0, 500)
        }
      }
      modelBtn.click()
      await sleep(400)
      const menu = document.querySelector('[aria-label="Agents"]')
      const items = menu
        ? [...menu.querySelectorAll('button')].map((b) => (b.textContent || '').trim())
        : []
      const selected = (modelBtn.textContent || '').trim()
      const dataLabels = menu
        ? [...menu.querySelectorAll('[data-agent-label]')].map((b) => b.getAttribute('data-agent-label'))
        : []
      return { selected, items, dataLabels, menuPresent: !!menu }
    })()`,
    awaitPromise: true,
    returnByValue: true
  })

  return {
    enter: enter.result?.value,
    snap: snapEval.result?.value,
    menu: openMenu.result?.value
  }
})

console.log(JSON.stringify(result, null, 2))

const labels = result.snap?.agentLabels
const items = result.menu?.items || []
const dataLabels = result.menu?.dataLabels || []
const ok =
  labels?.groq === 'ProofGroqAgent' &&
  labels?.google === 'ProofGoogleAgent' &&
  (items.some((t) => t.includes('ProofGroqAgent')) || dataLabels.includes('ProofGroqAgent')) &&
  (items.some((t) => t.includes('ProofGoogleAgent')) || dataLabels.includes('ProofGoogleAgent'))

console.log(ok ? 'PROOF_OK' : 'PROOF_FAIL')
process.exit(ok ? 0 : 1)
