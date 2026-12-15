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
const page = targets.find((t) => t.type === 'page' && /view=ide/i.test(t.url || '') && t.webSocketDebuggerUrl)
const parent = connectCdp(page.webSocketDebuggerUrl)
await parent.ready
await parent.send('Runtime.enable')
await parent.send('Runtime.evaluate', {
  awaitPromise: true,
  expression: `(async () => {
    const wv = document.querySelector('webview');
    wv.setZoomFactor(1);
    wv.setZoomLevel(0);
    await new Promise((r) => setTimeout(r, 300));
    // reload guest so Monaco lays out at zoom 1
    const src = wv.src;
    wv.src = 'about:blank';
    await new Promise((r) => setTimeout(r, 200));
    wv.src = src;
    return true;
  })()`
})
parent.ws.close()

await new Promise((r) => setTimeout(r, 8000))
const targets2 = await getJson('http://127.0.0.1:9222/json/list')
const wb = targets2.find(
  (t) =>
    t.webSocketDebuggerUrl &&
    /127\.0\.0\.1(?::\d+)?\//i.test(t.url || '') &&
    !/localhost:5173/i.test(t.url || '') &&
    !/devtools/i.test(t.url || '')
)
console.log('wb', wb?.url, wb?.title)
const guest = connectCdp(wb.webSocketDebuggerUrl)
await guest.ready
await guest.send('Runtime.enable')

const open = await guest.send('Runtime.evaluate', {
  awaitPromise: true,
  returnByValue: true,
  expression: `(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const fire = (opts) => document.dispatchEvent(new KeyboardEvent('keydown', Object.assign({ bubbles: true, cancelable: true, composed: true }, opts)));
    for (let i = 0; i < 40; i++) {
      if (document.querySelector('.monaco-workbench')) break;
      await sleep(200);
    }
    window.__voxdevFillPaused = true;
    try {
      fire({ key: 'p', code: 'KeyP', ctrlKey: true, keyCode: 80, which: 80 });
      await sleep(500);
      let input = document.querySelector('.quick-input-widget input');
      for (let i = 0; i < 20 && !input; i++) {
        await sleep(100);
        input = document.querySelector('.quick-input-widget input');
      }
      if (input) {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
        setter?.call(input, 'index.js');
        input.dispatchEvent(new Event('input', { bubbles: true }));
        await sleep(500);
        const picks = Array.from(document.querySelectorAll('.quick-input-widget .monaco-list-row'));
        const pick = picks.find((p) => /index\\.js/i.test(p.getAttribute('aria-label') || p.textContent || ''));
        if (pick) pick.click();
        else fire({ key: 'Enter', code: 'Enter', keyCode: 13, which: 13 });
        await sleep(700);
      }
      fire({ key: 'Escape', code: 'Escape', keyCode: 27, which: 27 });
    } finally {
      window.__voxdevFillPaused = false;
      try { window.__voxdevFill?.(); } catch (_) {}
    }
    const monaco = document.querySelector('.monaco-editor')?.getBoundingClientRect();
    const vs = document.querySelector('.monaco-editor .scrollbar.vertical')?.getBoundingClientRect();
    const ed = document.querySelector('.part.editor')?.getBoundingClientRect();
    return {
      vw: innerWidth,
      vh: innerHeight,
      dpr: devicePixelRatio,
      editor: ed && { w: Math.round(ed.width), h: Math.round(ed.height), l: Math.round(ed.left) },
      monaco: monaco && { w: Math.round(monaco.width) },
      vscroll: vs && { l: Math.round(vs.left), r: Math.round(vs.right), rightGap: Math.round(innerWidth - vs.right) },
      tabs: Array.from(document.querySelectorAll('.tab')).map((t) => (t.textContent || '').trim()),
      lines: Array.from(document.querySelectorAll('.view-line')).map((n) => n.textContent || '').join('\\n').slice(0, 120),
      title: document.title
    };
  })()`
})
console.log(JSON.stringify(open.result.value, null, 2))
guest.ws.close()
