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
          } catch (err) {
            reject(err)
          }
        })
      })
      .on('error', reject)
  })
}

async function rawData(data) {
  if (typeof data === 'string') return data
  if (Buffer.isBuffer(data)) return data.toString('utf8')
  if (typeof data?.text === 'function') return await data.text()
  return String(data)
}

function connectCdp(wsUrl) {
  const ws = new WebSocket(wsUrl)
  let nextId = 1
  const pending = new Map()
  const ready = new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true })
    ws.addEventListener('error', reject, { once: true })
  })
  ws.addEventListener('message', async (event) => {
    const text = await rawData(event.data)
    let msg
    try {
      msg = JSON.parse(text)
    } catch {
      return
    }
    if (msg.id != null && pending.has(msg.id)) {
      const { resolve, reject, timer } = pending.get(msg.id)
      pending.delete(msg.id)
      clearTimeout(timer)
      if (msg.error) reject(new Error(JSON.stringify(msg.error)))
      else resolve(msg.result)
    }
  })
  async function send(method, params = {}, timeoutMs = 12000) {
    await ready
    const id = nextId++
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id)
        reject(new Error(`CDP timeout ${method}`))
      }, timeoutMs)
      pending.set(id, { resolve, reject, timer })
      ws.send(JSON.stringify({ id, method, params }))
    })
  }
  return { ws, send, ready }
}

async function evalGuest(cdp, expression, awaitPromise = false) {
  const r = await cdp.send('Runtime.evaluate', {
    returnByValue: true,
    awaitPromise,
    expression
  })
  return r?.result?.value
}

const list = await getJson('http://127.0.0.1:9222/json/list')
const wb = list.find(
  (t) => t.webSocketDebuggerUrl && /127\.0\.0\.1/i.test(t.url || '') && /folder=/i.test(t.url || '')
)
if (!wb) {
  console.error('no guest')
  process.exit(1)
}
const cdp = connectCdp(wb.webSocketDebuggerUrl)
await cdp.ready
await cdp.send('Runtime.enable')

const before = await evalGuest(
  cdp,
  `({
    tabs: Array.from(document.querySelectorAll('.tab')).map((t) => (t.textContent || '').trim()),
    active: (document.querySelector('.tab.active')?.textContent || '').trim(),
    lines: Array.from(document.querySelectorAll('.view-line')).map((n) => n.textContent || '').join('\\n').slice(0, 120),
    body: (document.body?.innerText || '').slice(0, 160)
  })`
)
console.log('before', before)

const clickIndex = await evalGuest(
  cdp,
  `(() => {
    const t = Array.from(document.querySelectorAll('.tab')).find((x) => (x.textContent || '').includes('index.js'));
    if (!t) return { ok: false };
    t.click();
    return { ok: true, label: (t.textContent || '').trim() };
  })()`
)
console.log('clickIndex', clickIndex)
await new Promise((r) => setTimeout(r, 250))
const afterIndex = await evalGuest(
  cdp,
  `({
    active: (document.querySelector('.tab.active')?.textContent || '').trim(),
    lines: Array.from(document.querySelectorAll('.view-line')).map((n) => n.textContent || '').join('\\n').slice(0, 120)
  })`
)
console.log('afterIndex', afterIndex)

const clickReadme = await evalGuest(
  cdp,
  `(() => {
    const t = Array.from(document.querySelectorAll('.tab')).find((x) => (x.textContent || '').includes('README.md'));
    if (!t) return { ok: false };
    t.click();
    return { ok: true, label: (t.textContent || '').trim() };
  })()`
)
console.log('clickReadme', clickReadme)
await new Promise((r) => setTimeout(r, 250))
const afterReadme = await evalGuest(
  cdp,
  `({
    active: (document.querySelector('.tab.active')?.textContent || '').trim(),
    lines: Array.from(document.querySelectorAll('.view-line')).map((n) => n.textContent || '').join('\\n').slice(0, 120),
    body: (document.body?.innerText || '').slice(0, 200)
  })`
)
console.log('afterReadme', afterReadme)

const rowOpen = await evalGuest(
  cdp,
  `(() => {
    const row = Array.from(document.querySelectorAll('.monaco-list-row')).find((r) =>
      (r.getAttribute('aria-label') || r.textContent || '').includes('index.js')
    );
    if (!row) return { ok: false, reason: 'no-row' };
    row.click();
    return { ok: true, label: (row.getAttribute('aria-label') || row.textContent || '').trim() };
  })()`
)
console.log('rowOpen index', rowOpen)
await new Promise((r) => setTimeout(r, 300))
const afterRow = await evalGuest(
  cdp,
  `({
    active: (document.querySelector('.tab.active')?.textContent || '').trim(),
    lines: Array.from(document.querySelectorAll('.view-line')).map((n) => n.textContent || '').join('\\n').slice(0, 120)
  })`
)
console.log('afterRow', afterRow)

cdp.ws.close()
