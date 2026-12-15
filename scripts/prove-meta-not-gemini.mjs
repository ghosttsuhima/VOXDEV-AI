/**
 * Prove Meta/OpenRouter keys never hit Gemini.
 * 1) Pure fingerprint checks
 * 2) CDP: save sk-or-… on Google tab → rebinds to OpenRouter
 * 3) CDP: aiAsk with that setup → error must NOT mention Gemini 400
 */
import http from 'node:http'

function detectKeyKind(raw) {
  const key = String(raw || '').trim()
  if (/^gsk_/i.test(key)) return 'groq'
  if (/^sk-or-/i.test(key)) return 'openrouter'
  if (/^AIza/i.test(key)) return 'google'
  return 'unknown'
}

function coerceProviderForKey(provider, apiKey) {
  const kind = detectKeyKind(apiKey)
  if (kind === 'unknown' || kind === provider) return { provider, rebound: false }
  return { provider: kind, rebound: true, from: provider }
}

function assertKeyMatchesProvider(provider, apiKey) {
  const kind = detectKeyKind(apiKey)
  if (kind === 'unknown' || kind === provider) return
  throw new Error(`mismatch ${kind} vs ${provider}`)
}

// --- unit ---
const u1 = detectKeyKind('sk-or-v1-fake')
const u2 = coerceProviderForKey('google', 'sk-or-v1-fake')
let u3ok = false
try {
  assertKeyMatchesProvider('google', 'sk-or-v1-fake')
} catch {
  u3ok = true
}
const unitOk =
  u1 === 'openrouter' && u2.rebound === true && u2.provider === 'openrouter' && u3ok
console.log('unit', { u1, u2, u3ok, unitOk })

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

let cdpOk = false
let cdpDetail = null
try {
  cdpDetail = await withCdp(async ({ send }) => {
    await send('Runtime.enable')
    await send('Page.enable')
    await send('Page.reload', { ignoreCache: true })
    await new Promise((r) => setTimeout(r, 2500))

    const out = await send('Runtime.evaluate', {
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

        // Clear Google so a leftover Gemini key cannot mask the bug.
        await window.electronAPI.aiSettingsClearKey({ provider: 'google' })
        await window.electronAPI.aiSettingsClearKey({ provider: 'openrouter' })

        // Simulate user mistake: Google tab + agent name "meta" + OpenRouter key.
        const save = await window.electronAPI.aiSettingsSetKey({
          key: 'sk-or-v1-PROOF_FAKE_OPENROUTER_KEY_NOT_REAL',
          provider: 'google',
          agentLabel: 'meta'
        })

        const snap = await window.electronAPI.aiSettingsGet()

        // OpenRouter path after rebound — must not surface Gemini 400.
        const askOr = await window.electronAPI.aiAsk({
          question: 'ping',
          model: 'Auto',
          provider: 'openrouter'
        })
        // Google selected with no Google key — must not call Gemini with the OR key.
        const askGoogle = await window.electronAPI.aiAsk({
          question: 'ping',
          model: 'Auto',
          provider: 'google'
        })

        const errOr = !askOr.ok ? String(askOr.error || '') : ''
        const errGoogle = !askGoogle.ok ? String(askGoogle.error || '') : ''
        const geminiRe = /Gemini error|generativelanguage|INVALID_ARGUMENT|API key not valid/i
        const hitGemini = geminiRe.test(errOr) || geminiRe.test(errGoogle)

        return {
          save: {
            ok: save.ok,
            provider: save.provider,
            reboundTo: save.reboundTo || null,
            reboundFrom: save.reboundFrom || null,
            hasOpenRouterKey: save.hasOpenRouterKey,
            hasGoogleKey: save.hasGoogleKey,
            reboundMessage: save.reboundMessage || null
          },
          snap: {
            provider: snap.provider,
            hasOpenRouterKey: snap.hasOpenRouterKey,
            hasGoogleKey: snap.hasGoogleKey,
            labels: snap.agentLabels
          },
          askOr: { ok: askOr.ok, error: errOr.slice(0, 300) },
          askGoogle: { ok: askGoogle.ok, error: errGoogle.slice(0, 300) },
          hitGemini
        }
      })()`,
      awaitPromise: true,
      returnByValue: true
    })
    return out.result?.value
  })

  const orErr = cdpDetail?.askOr?.error || ''
  const gErr = cdpDetail?.askGoogle?.error || ''
  cdpOk =
    !!cdpDetail &&
    cdpDetail.save?.ok === true &&
    cdpDetail.save?.reboundTo === 'openrouter' &&
    cdpDetail.save?.hasOpenRouterKey === true &&
    cdpDetail.save?.hasGoogleKey === false &&
    cdpDetail.hitGemini === false &&
    cdpDetail.askOr?.ok === false &&
    /openrouter/i.test(orErr) &&
    !/Gemini error|API key not valid/i.test(orErr) &&
    cdpDetail.askGoogle?.ok === false &&
    /Google|API key not set/i.test(gErr) &&
    !/Gemini error 400|API key not valid/i.test(gErr)
} catch (e) {
  cdpDetail = { error: e instanceof Error ? e.message : String(e) }
}

console.log(JSON.stringify({ cdpDetail, unitOk, cdpOk }, null, 2))
const ok = unitOk && cdpOk
console.log(ok ? 'PROOF_OK' : 'PROOF_FAIL')
process.exit(ok ? 0 : 1)
