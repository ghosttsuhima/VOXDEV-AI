import http from 'node:http'

function getJson(url) {
  return new Promise((resolve, reject) => {
    http
      .get(url, (res) => {
        let body = ''
        res.setEncoding('utf8')
        res.on('data', (c) => (body += c))
        res.on('end', () => resolve(JSON.parse(body)))
      })
      .on('error', reject)
  })
}

async function rawData(data) {
  if (typeof data === 'string') return data
  if (Buffer.isBuffer(data)) return data.toString('utf8')
  if (typeof data?.arrayBuffer === 'function') return Buffer.from(await data.arrayBuffer()).toString('utf8')
  return String(data)
}

function connect(wsUrl) {
  const ws = new WebSocket(wsUrl)
  let id = 1
  const pending = new Map()
  const ready = new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true })
    ws.addEventListener('error', reject, { once: true })
  })
  ws.addEventListener('message', async (ev) => {
    const msg = JSON.parse(await rawData(ev.data))
    if (msg.id != null && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id)
      pending.delete(msg.id)
      if (msg.error) reject(new Error(JSON.stringify(msg.error)))
      else resolve(msg.result)
    }
  })
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const i = id++
      const t = setTimeout(() => reject(new Error('timeout ' + method)), 20000)
      pending.set(i, {
        resolve: (v) => {
          clearTimeout(t)
          resolve(v)
        },
        reject: (e) => {
          clearTimeout(t)
          reject(e)
        }
      })
      ready.then(() => ws.send(JSON.stringify({ id: i, method, params })))
    })
  return { ws, send, ready }
}

const list = await getJson('http://127.0.0.1:9222/json/list')
const frame = list.find(
  (t) => /127\.0\.0\.1(?::\d+)?\//i.test(t.url || '') && !/localhost:5173/i.test(t.url || '')
)
if (!frame) {
  console.error('no frame')
  process.exit(1)
}
const cdp = connect(frame.webSocketDebuggerUrl)
await cdp.ready
await cdp.send('Runtime.enable')

const result = await cdp.send('Runtime.evaluate', {
  returnByValue: true,
  awaitPromise: true,
  expression: `(async () => {
    // Temporarily reveal sidebar so the list can receive activation, then hide again.
    const sidebar = document.querySelector('.part.sidebar');
    const prev = sidebar ? sidebar.getAttribute('style') : null;
    if (sidebar) {
      sidebar.style.setProperty('display', 'block', 'important');
      sidebar.style.setProperty('width', '260px', 'important');
      sidebar.style.setProperty('visibility', 'visible', 'important');
      sidebar.style.setProperty('pointer-events', 'auto', 'important');
    }
    await new Promise((r) => setTimeout(r, 200));
    const rows = Array.from(document.querySelectorAll('.monaco-list-row'));
    const readme = rows.find((r) => /README\\.md/i.test(r.getAttribute('aria-label') || r.textContent || ''));
    if (!readme) {
      return { ok: false, reason: 'no-readme', rows: rows.map((r) => r.getAttribute('aria-label')) };
    }
    readme.click();
    readme.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, view: window }));
    await new Promise((r) => setTimeout(r, 800));
    if (sidebar) {
      sidebar.style.setProperty('display', 'none', 'important');
      sidebar.style.setProperty('width', '0', 'important');
    }
    return {
      ok: true,
      tabs: Array.from(document.querySelectorAll('.tabs-container .tab')).map((t) =>
        (t.textContent || '').trim()
      ),
      view: Array.from(document.querySelectorAll('.view-line'))
        .map((n) => n.textContent || '')
        .join('\\n')
        .slice(0, 300),
      hasEditor: !!document.querySelector('.monaco-editor')
    };
  })()`
})

console.log(JSON.stringify(result.result.value, null, 2))
cdp.ws.close()
