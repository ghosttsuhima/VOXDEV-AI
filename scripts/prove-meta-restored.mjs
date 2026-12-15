/**
 * Prove Meta is back in Agents list with OpenRouter key slot still present.
 * Never prints secret values — names, counts, and boolean key flags only.
 */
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

const result = await withCdp(async ({ send, url }) => {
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
      await sleep(700)
      clickText(/new chat/i)
      await sleep(700)

      const before = await window.electronAPI.aiSettingsGet()
      // Label-only upsert Meta again — must not drop Anthropic / others; empty key keeps OR slot.
      const upsert = await window.electronAPI.aiSettingsSetKey({
        key: '',
        provider: 'openrouter',
        agentLabel: 'Meta'
      })
      const after = await window.electronAPI.aiSettingsGet()

      const modelBtn = document.querySelector('.ide-model-btn')
      if (modelBtn) {
        modelBtn.dispatchEvent(
          new MouseEvent('click', { bubbles: true, cancelable: true, view: window })
        )
        await sleep(400)
      }
      const menu = document.querySelector('[aria-label="Agents"]')
      const buttons = menu ? [...menu.querySelectorAll('button')] : []
      const menuLabels = buttons
        .map((b) => b.getAttribute('data-agent-label') || (b.textContent || '').trim())
        .filter(Boolean)

      const agentNames = Array.isArray(after.agents)
        ? after.agents.map((a) => a.name)
        : []
      const providers = Array.isArray(after.agents)
        ? after.agents.map((a) => a.provider)
        : []

      return {
        url: location.href,
        upsertOk: !!upsert?.ok,
        upsertError: upsert?.error || null,
        beforeCount: Array.isArray(before.agents) ? before.agents.length : null,
        beforeNames: Array.isArray(before.agents) ? before.agents.map((a) => a.name) : null,
        afterCount: agentNames.length,
        afterNames: agentNames,
        afterProviders: providers,
        hasGroqKey: !!after.hasGroqKey,
        hasGoogleKey: !!after.hasGoogleKey,
        hasOpenRouterKey: !!after.hasOpenRouterKey,
        menuCount: buttons.length,
        menuLabels,
        selected: (modelBtn?.textContent || '').trim() || null
      }
    })()`,
    awaitPromise: true,
    returnByValue: true
  })

  return { cdpUrl: url, ...(run.result?.value || { error: run }) }
})

const required = ['KeepGroq', 'Google', 'Meta', 'Anthropic']
const names = result.afterNames || []
const allPresent = required.every((n) => names.includes(n))
const metaPresent = names.includes('Meta')
const keyOk =
  result.hasGroqKey === true &&
  result.hasGoogleKey === true &&
  result.hasOpenRouterKey === true
const menuHasMeta = (result.menuLabels || []).some((l) => /Meta/i.test(String(l)))
const siblingsKept =
  names.includes('Anthropic') && names.includes('KeepGroq') && names.includes('Google')

const ok =
  result.upsertOk === true &&
  allPresent &&
  metaPresent &&
  keyOk &&
  siblingsKept &&
  result.afterCount >= 4 &&
  (menuHasMeta || result.menuCount >= 4)

const report = {
  afterCount: result.afterCount,
  afterNames: result.afterNames,
  afterProviders: result.afterProviders,
  keyFlags: {
    groq: result.hasGroqKey,
    google: result.hasGoogleKey,
    openrouter: result.hasOpenRouterKey
  },
  menuCount: result.menuCount,
  menuLabels: result.menuLabels,
  upsertOk: result.upsertOk,
  upsertError: result.upsertError,
  allPresent,
  metaPresent,
  keyOk,
  siblingsKept,
  menuHasMeta,
  ok
}

console.log(JSON.stringify(report, null, 2))
console.log(ok ? 'PROOF_OK' : 'PROOF_FAIL')
process.exit(ok ? 0 : 1)
