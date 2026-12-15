import http from 'node:http'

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
  const target = pages.find((t) => /index\.html|localhost:5173|file:/.test(String(t.url))) || pages[0]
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

// Restart may be needed — wait for CDP
for (let i = 0; i < 20; i++) {
  try {
    await getJson('http://127.0.0.1:9222/json/list')
    break
  } catch {
    await new Promise((r) => setTimeout(r, 500))
  }
}

const result = await withCdp(async ({ send, url }) => {
  console.log('cdp', url)
  await send('Runtime.enable')
  await send('Page.enable')
  await send('Page.reload', { ignoreCache: true })
  await new Promise((r) => setTimeout(r, 2800))

  const run = await send('Runtime.evaluate', {
    expression: `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
      const clickText = (re) => {
        const el = [...document.querySelectorAll('button,a')].find((b) => re.test(b.textContent || ''))
        if (el) el.click()
        return !!el
      }

      clickText(/private offline|continue in private|offline mode/i)
      await sleep(700)
      clickText(/new chat/i)
      await sleep(700)

      const before = await window.electronAPI.aiSettingsGet()
      // Rename Google agent to "meta" WITHOUT touching keys (empty key = label-only).
      const save = await window.electronAPI.aiSettingsSetKey({
        key: '',
        provider: 'google',
        agentLabel: 'meta'
      })
      // Also set a distinct Groq label so both custom names are visible.
      const saveGroq = await window.electronAPI.aiSettingsSetKey({
        key: '',
        provider: 'groq',
        agentLabel: 'KeepGroq'
      })
      const after = await window.electronAPI.aiSettingsGet()
      return {
        beforeFlags: { groq: before.hasGroqKey, google: before.hasGoogleKey, labels: before.agentLabels },
        save,
        saveGroq,
        afterFlags: { groq: after.hasGroqKey, google: after.hasGoogleKey, labels: after.agentLabels }
      }
    })()`,
    awaitPromise: true,
    returnByValue: true
  })

  // Reload so React state picks up new labels, then open Agents menu.
  await send('Page.reload', { ignoreCache: true })
  await new Promise((r) => setTimeout(r, 2800))

  const menuRun = await send('Runtime.evaluate', {
    expression: `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
      const clickText = (re) => {
        const el = [...document.querySelectorAll('button,a')].find((b) => re.test(b.textContent || ''))
        if (el) el.click()
        return !!el
      }
      clickText(/private offline|continue in private|offline mode/i)
      await sleep(700)
      clickText(/new chat/i)
      await sleep(700)
      const modelBtn = document.querySelector('.ide-model-btn')
      if (!modelBtn) return { error: 'no model btn' }
      modelBtn.click()
      await sleep(400)
      const menu = document.querySelector('[aria-label="Agents"]')
      const buttons = menu ? [...menu.querySelectorAll('button')] : []
      return {
        count: buttons.length,
        items: buttons.map((b) => (b.textContent || '').replace(/\\s+/g, ' ').trim()),
        providers: buttons.map((b) => b.getAttribute('data-agent-provider')),
        labels: buttons.map((b) => b.getAttribute('data-agent-label')),
        families: buttons.map((b) => b.getAttribute('data-agent-family')),
        selected: (modelBtn.textContent || '').trim()
      }
    })()`,
    awaitPromise: true,
    returnByValue: true
  })

  return { ...(run.result?.value || {}), menu: menuRun.result?.value }
})

console.log(JSON.stringify(result, null, 2))

const providers = result?.menu?.providers || []
const labels = result?.menu?.labels || []
const after = result?.afterFlags
const ok =
  result?.save?.ok === true &&
  result?.saveGroq?.ok === true &&
  after?.groq === true &&
  after?.google === true &&
  after?.labels?.google === 'meta' &&
  after?.labels?.groq === 'KeepGroq' &&
  result?.menu?.count === 2 &&
  providers.includes('groq') &&
  providers.includes('google') &&
  labels.includes('meta') &&
  labels.includes('KeepGroq') &&
  (result?.menu?.families || []).includes('Google') &&
  (result?.menu?.families || []).includes('Groq')

console.log(ok ? 'PROOF_OK' : 'PROOF_FAIL')
process.exit(ok ? 0 : 1)
