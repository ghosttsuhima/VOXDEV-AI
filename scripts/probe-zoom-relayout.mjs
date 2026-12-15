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

async function measure(label) {
  const r = await cdp.send('Runtime.evaluate', {
    returnByValue: true,
    expression: `(() => {
      const monaco = document.querySelector('.monaco-editor')?.getBoundingClientRect();
      const vs = document.querySelector('.monaco-editor .scrollbar.vertical')?.getBoundingClientRect();
      const container = document.querySelector('.editor-container')?.getBoundingClientRect();
      return {
        label: ${JSON.stringify(label)},
        vw: innerWidth,
        container: container && Math.round(container.width),
        monaco: monaco && Math.round(monaco.width),
        rightGap: vs ? Math.round(innerWidth - vs.right) : null,
        lines: Array.from(document.querySelectorAll('.view-line')).map(n => n.textContent||'').join('\\n').slice(0,40)
      };
    })()`
  })
  return r.result.value
}

console.log('before', await measure('before'))

await cdp.send('Runtime.evaluate', {
  awaitPromise: true,
  expression: `(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    // Escape overlays
    for (let i = 0; i < 3; i++) {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true, keyCode: 27, which: 27 }));
      await sleep(40);
    }
    // Zoom nudge
    document.body.style.zoom = '1.01';
    window.dispatchEvent(new Event('resize'));
    await sleep(80);
    document.body.style.zoom = '1';
    window.dispatchEvent(new Event('resize'));
    await sleep(80);
    // Toggle workbench class
    const wb = document.querySelector('.monaco-workbench');
    wb?.classList.add('voxdev-relayout');
    await sleep(40);
    wb?.classList.remove('voxdev-relayout');
    window.dispatchEvent(new Event('resize'));
    // Fire visualViewport resize if present
    window.visualViewport?.dispatchEvent?.(new Event('resize'));
    await sleep(200);
    // Try define/require from VS Code loader
    let requireFn = window.require;
    if (!requireFn && typeof window.define === 'function') {
      // _amdLoaderGlobal etc
      requireFn = window.require || window.requirejs;
    }
    if (typeof requireFn === 'function') {
      await new Promise((resolve) => {
        try {
          requireFn(['vs/workbench/services/editor/common/editorService'], () => resolve(), () => resolve());
        } catch { resolve(); }
        setTimeout(resolve, 500);
      });
    }
  })()`
})

console.log('after', await measure('after'))

// CDP Emulation resize trick
await cdp.send('Emulation.setDeviceMetricsOverride', {
  width: 2999,
  height: 1471,
  deviceScaleFactor: 1,
  mobile: false
})
await new Promise((r) => setTimeout(r, 200))
await cdp.send('Emulation.setDeviceMetricsOverride', {
  width: 3000,
  height: 1472,
  deviceScaleFactor: 1,
  mobile: false
})
await new Promise((r) => setTimeout(r, 300))
console.log('afterEmulation', await measure('emulation'))
await cdp.send('Emulation.clearDeviceMetricsOverride').catch(() => {})
cdp.ws.close()
