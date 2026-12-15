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
  async function send(method, params = {}, timeoutMs = 30000) {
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

const targets = await getJson('http://127.0.0.1:9222/json/list')
const wb = targets.find(
  (t) =>
    t.webSocketDebuggerUrl &&
    /127\.0\.0\.1(?::\d+)?\//i.test(t.url || '') &&
    !/localhost:5173/i.test(t.url || '') &&
    !/devtools/i.test(t.url || '')
)
const cdp = connectCdp(wb.webSocketDebuggerUrl)
await cdp.ready
await cdp.send('Runtime.enable')
const r = await cdp.send('Runtime.evaluate', {
  awaitPromise: true,
  returnByValue: true,
  expression: `(async () => {
    // Close quick input
    for (let i = 0; i < 3; i++) {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true, keyCode: 27, which: 27 }));
      await new Promise((r) => setTimeout(r, 50));
    }
    const ed = document.querySelector('.monaco-editor');
    const keys = ed ? Object.keys(ed) : [];
    const priv = keys.filter((k) => /editor|monaco|context/i.test(k) || k.startsWith('__'));
    // Try to find layoutInfo via internal property
    let layoutInfo = null;
    let opts = null;
    for (const k of keys) {
      try {
        const v = ed[k];
        if (v && typeof v === 'object' && typeof v.getLayoutInfo === 'function') {
          layoutInfo = v.getLayoutInfo();
          opts = v.getOption?.(16) || v.getOptions?.() || null;
          break;
        }
        if (v && typeof v === 'object' && v._modelData && typeof v.getLayoutInfo === 'function') {
          layoutInfo = v.getLayoutInfo();
          break;
        }
      } catch (_) {}
    }
    // Walk child elements that end before vw
    const short = [];
    const walk = (el, depth = 0) => {
      if (!el || depth > 5) return;
      for (const c of el.children || []) {
        const r = c.getBoundingClientRect();
        if (r.width > 100 && r.right < innerWidth - 50 && r.left < 100) {
          short.push({
            depth,
            cls: (c.className || '').toString().slice(0, 80),
            l: Math.round(r.left),
            w: Math.round(r.width),
            r: Math.round(r.right),
            styleW: c.style.width
          });
        }
        walk(c, depth + 1);
      }
    };
    walk(document.querySelector('.overflow-guard'));
    const vs = document.querySelector('.monaco-editor .scrollbar.vertical')?.getBoundingClientRect();
    return {
      vw: innerWidth,
      priv: priv.slice(0, 30),
      layoutInfo,
      short: short.slice(0, 25),
      vscroll: vs && { l: Math.round(vs.left), r: Math.round(vs.right), rightGap: Math.round(innerWidth - vs.right) },
      qi: document.querySelector('.quick-input-widget') && getComputedStyle(document.querySelector('.quick-input-widget')).display,
      text: (document.body.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 160)
    };
  })()`
})
console.log(JSON.stringify(r.result.value, null, 2))
cdp.ws.close()
