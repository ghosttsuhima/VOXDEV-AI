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
  async function send(method, params = {}, timeoutMs = 20000) {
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

const list = await getJson('http://127.0.0.1:9222/json/list')
const page = list.find((t) => t.type === 'page' && /view=ide/i.test(t.url || ''))
const guest = list.find((t) => /folder=/i.test(t.url || '') && /127\.0\.0\.1/i.test(t.url || ''))
console.log('page', page?.url)
console.log('guest', guest?.title, guest?.url)

const parent = connectCdp(page.webSocketDebuggerUrl)
await parent.ready
await parent.send('Runtime.enable')
const host = await parent.send('Runtime.evaluate', {
  returnByValue: true,
  expression: `({
    actions: Array.from(document.querySelectorAll('.iwp-explorer__action')).map((b) => b.getAttribute('aria-label')),
    selected: Array.from(document.querySelectorAll('.iwp-tree-row.is-selected')).map((n) => (n.textContent||'').trim()),
    rows: Array.from(document.querySelectorAll('.iwp-tree-row')).map((n) => (n.textContent||'').trim()).slice(0, 15),
    hasCreate: typeof window.electronAPI?.createFile,
    hasMkdir: typeof window.electronAPI?.mkdir
  })`
})
console.log('host', host?.result?.value)

// Click hello_prove.py in VOXDEV explorer
const click = await parent.send('Runtime.evaluate', {
  returnByValue: true,
  awaitPromise: true,
  expression: `(async () => {
    const row = Array.from(document.querySelectorAll('.iwp-tree-row')).find((n) => (n.textContent||'').includes('hello_prove.py'));
    if (!row) return { ok: false };
    row.click();
    await new Promise((r) => setTimeout(r, 800));
    return { ok: true, selected: Array.from(document.querySelectorAll('.iwp-tree-row.is-selected')).map((n) => (n.textContent||'').trim()) };
  })()`
})
console.log('click host row', click?.result?.value)
parent.ws.close()

await new Promise((r) => setTimeout(r, 500))
const g = connectCdp(guest.webSocketDebuggerUrl)
await g.ready
await g.send('Runtime.enable')
const before = await g.send('Runtime.evaluate', {
  returnByValue: true,
  expression: `({
    active: (document.querySelector('.tab.active')?.textContent||'').trim(),
    tabs: Array.from(document.querySelectorAll('.tab')).map((t)=>(t.textContent||'').trim()),
    rows: Array.from(document.querySelectorAll('.monaco-list-row')).map((r)=>(r.getAttribute('aria-label')||r.textContent||'').trim()).slice(0,20),
    hasHelper: typeof window.__voxdevOpenFile
  })`
})
console.log('guest before open', before?.result?.value)

const opened = await g.send('Runtime.evaluate', {
  returnByValue: true,
  awaitPromise: true,
  expression: `(async () => {
    if (typeof window.__voxdevOpenFile !== 'function') return { ok: false, reason: 'no-helper' };
    return await window.__voxdevOpenFile('C:/Projects/inventory-management/hello_prove.py', 'hello_prove.py');
  })()`
})
console.log('open helper', opened?.result?.value)
g.ws.close()
