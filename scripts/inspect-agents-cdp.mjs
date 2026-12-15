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

const result = await withCdp(async ({ send, url }) => {
  await send('Runtime.enable')
  const run = await send('Runtime.evaluate', {
    expression: `(async () => {
      const api = window.electronAPI
      if (!api?.aiSettingsGet) return { error: 'no aiSettingsGet' }
      const snap = await api.aiSettingsGet()
      return {
        provider: snap.provider,
        model: snap.model,
        activeAgentId: snap.activeAgentId ?? null,
        agentLabels: snap.agentLabels || null,
        agents: Array.isArray(snap.agents)
          ? snap.agents.map((a) => ({ name: a.name, provider: a.provider, id: a.id }))
          : null,
        agentsCount: Array.isArray(snap.agents) ? snap.agents.length : null,
        hasGroqKey: !!snap.hasGroqKey,
        hasGoogleKey: !!snap.hasGoogleKey,
        hasOpenRouterKey: !!snap.hasOpenRouterKey,
        hasRemoveAgent: typeof api.aiSettingsRemoveAgent === 'function',
        settingsDir: snap.settingsDir || null
      }
    })()`,
    awaitPromise: true,
    returnByValue: true
  })
  return { url, snap: run.result?.value }
})

console.log(JSON.stringify(result, null, 2))
