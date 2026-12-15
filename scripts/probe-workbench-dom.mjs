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
  (t) =>
    /127\.0\.0\.1(?::\d+)?\//i.test(t.url || '') &&
    !/localhost:5173/i.test(t.url || '') &&
    t.webSocketDebuggerUrl
)
if (!frame) {
  console.error(
    'no frame',
    list.map((t) => t.url)
  )
  process.exit(1)
}
console.log('frame', frame.url)
const cdp = connect(frame.webSocketDebuggerUrl)
await cdp.ready
await cdp.send('Runtime.enable')

const dump = await cdp.send('Runtime.evaluate', {
  returnByValue: true,
  expression: `(() => {
    const labels = Array.from(document.querySelectorAll('[aria-label]'))
      .map((e) => e.getAttribute('aria-label'))
      .filter(Boolean)
      .slice(0, 50);
    const rows = Array.from(document.querySelectorAll('.monaco-list-row')).map((e) => ({
      t: (e.textContent || '').trim().slice(0, 80),
      a: e.getAttribute('aria-label')
    }));
    return {
      labels,
      rows: rows.slice(0, 30),
      hasEditor: !!document.querySelector('.monaco-editor'),
      tabs: Array.from(document.querySelectorAll('.tabs-container .tab')).map((t) =>
        (t.textContent || '').trim()
      ),
      body: (document.body.innerText || '').replace(/\\s+/g, ' ').slice(0, 400)
    };
  })()`
})
console.log('dump', JSON.stringify(dump.result.value, null, 2))

const opened = await cdp.send('Runtime.evaluate', {
  returnByValue: true,
  awaitPromise: true,
  expression: `(async () => {
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'p', code: 'KeyP', ctrlKey: true, bubbles: true, cancelable: true })
    );
    await new Promise((r) => setTimeout(r, 600));
    const input = document.querySelector('.quick-input-widget input, .monaco-inputbox input');
    if (!input) {
      return {
        ok: false,
        reason: 'no-input',
        widget: !!document.querySelector('.quick-input-widget')
      };
    }
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, 'README.md');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 400));
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true })
    );
    await new Promise((r) => setTimeout(r, 1500));
    return {
      ok: true,
      tabs: Array.from(document.querySelectorAll('.tabs-container .tab')).map((t) =>
        (t.textContent || '').trim()
      ),
      view: Array.from(document.querySelectorAll('.view-line'))
        .map((n) => n.textContent || '')
        .join('\\n')
        .slice(0, 240)
    };
  })()`
})
console.log('quickopen', JSON.stringify(opened.result.value, null, 2))
cdp.ws.close()
