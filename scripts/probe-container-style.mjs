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
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    for (let i = 0; i < 5; i++) {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true, keyCode: 27, which: 27 }));
      await sleep(50);
    }
    const el = document.querySelector('.editor-container');
    const st = getComputedStyle(el);
    const parent = el.parentElement;
    const pst = getComputedStyle(parent);
    // Force full width + resize observer nudge without touching monaco internals
    el.style.setProperty('width', '100%', 'important');
    el.style.setProperty('right', '0', 'important');
    el.style.setProperty('left', '0', 'important');
    el.style.setProperty('position', 'absolute', 'important');
    el.style.setProperty('top', '35px', 'important');
    el.style.setProperty('bottom', '0', 'important');
    el.style.setProperty('height', 'auto', 'important');
    const inst = document.querySelector('.editor-instance');
    if (inst) {
      inst.style.setProperty('width', '100%', 'important');
      inst.style.setProperty('height', '100%', 'important');
    }
    window.dispatchEvent(new Event('resize'));
    await sleep(100);
    // Nudge pixel width to fire observers then set 100%
    const pw = Math.round(parent.getBoundingClientRect().width);
    el.style.setProperty('width', (pw - 1) + 'px', 'important');
    await sleep(50);
    el.style.setProperty('width', pw + 'px', 'important');
    window.dispatchEvent(new Event('resize'));
    await sleep(200);
    const monaco = document.querySelector('.monaco-editor')?.getBoundingClientRect();
    const vs = document.querySelector('.monaco-editor .scrollbar.vertical')?.getBoundingClientRect();
    const cr = el.getBoundingClientRect();
    return {
      vw: innerWidth,
      beforeHint: { styleW: el.getAttribute('style'), parentCls: parent.className.toString().slice(0,80) },
      computed: {
        width: st.width,
        position: st.position,
        display: st.display,
        flex: st.flex,
        parentDisplay: pst.display,
        parentPosition: pst.position
      },
      after: {
        container: { w: Math.round(cr.width), r: Math.round(cr.right) },
        monaco: monaco && { w: Math.round(monaco.width), r: Math.round(monaco.right) },
        vscroll: vs && { l: Math.round(vs.left), r: Math.round(vs.right), rightGap: Math.round(innerWidth - vs.right) },
        lines: Array.from(document.querySelectorAll('.view-line')).map(n => n.textContent||'').join('\\n').slice(0,60)
      }
    };
  })()`
})
console.log(JSON.stringify(r.result.value, null, 2))
cdp.ws.close()
