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
    const info = {
      hasRequire: typeof window.require,
      hasMonaco: typeof window.monaco,
      keys: Object.keys(window).filter((k) => /monaco|vscode|require|define/i.test(k)).slice(0, 40)
    };
    let layoutResult = null;
    const tryLayout = (editor) => {
      try {
        const container = document.querySelector('.editor-container');
        const w = Math.round(container.getBoundingClientRect().width) || window.innerWidth;
        const h = Math.round(container.getBoundingClientRect().height) || window.innerHeight;
        editor.layout({ width: w, height: h });
        return { w, h, ok: true };
      } catch (e) {
        return { err: String(e) };
      }
    };

    // 1) monaco global
    try {
      if (window.monaco?.editor?.getEditors) {
        const eds = window.monaco.editor.getEditors();
        layoutResult = { via: 'monaco', count: eds.length, ...(eds[0] ? tryLayout(eds[0]) : {}) };
      }
    } catch (e) {
      layoutResult = { via: 'monaco', err: String(e) };
    }

    // 2) AMD require codeEditorService
    if (!layoutResult?.ok && typeof window.require === 'function') {
      layoutResult = await new Promise((resolve) => {
        try {
          window.require(
            ['vs/editor/browser/services/codeEditorService'],
            (mod) => {
              try {
                const svc = mod.ICodeEditorService || mod.codeEditorService || mod;
                resolve({ via: 'amd-module', keys: Object.keys(mod || {}).slice(0, 20), modType: typeof mod });
              } catch (e) {
                resolve({ via: 'amd', err: String(e) });
              }
            },
            (err) => resolve({ via: 'amd', err: String(err) })
          );
        } catch (e) {
          resolve({ via: 'amd', err: String(e) });
        }
        setTimeout(() => resolve({ via: 'amd', err: 'timeout' }), 2000);
      });
    }

    // 3) Scan DOM object properties for editor with layout()
    if (!layoutResult?.ok) {
      const edEl = document.querySelector('.monaco-editor');
      const found = [];
      const scan = (obj, path, depth) => {
        if (!obj || depth > 3 || found.length > 0) return;
        let keys = [];
        try { keys = Reflect.ownKeys(obj); } catch { return; }
        for (const k of keys) {
          let v;
          try { v = obj[k]; } catch { continue; }
          if (!v || typeof v !== 'object') continue;
          if (typeof v.layout === 'function' && typeof v.getModel === 'function') {
            found.push({ path: path + '.' + String(k), layout: tryLayout(v) });
            return;
          }
        }
      };
      scan(edEl, 'el', 0);
      // Also check parent editor-instance
      scan(document.querySelector('.editor-instance'), 'instance', 0);
      layoutResult = { via: 'scan', found };
    }

    await sleep(100);
    const monaco = document.querySelector('.monaco-editor')?.getBoundingClientRect();
    const vs = document.querySelector('.monaco-editor .scrollbar.vertical')?.getBoundingClientRect();
    return {
      info,
      layoutResult,
      monaco: monaco && { w: Math.round(monaco.width), r: Math.round(monaco.right) },
      vscroll: vs && { l: Math.round(vs.left), r: Math.round(vs.right), rightGap: Math.round(innerWidth - vs.right) },
      lines: Array.from(document.querySelectorAll('.view-line')).map((n) => n.textContent || '').join('\\n').slice(0, 60)
    };
  })()`
})
console.log(JSON.stringify(r.result.value, null, 2))
cdp.ws.close()
