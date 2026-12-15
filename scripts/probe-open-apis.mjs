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
  async function send(method, params = {}, timeoutMs = 45000) {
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
const wb = list.find(
  (t) =>
    t.webSocketDebuggerUrl &&
    /127\.0\.0\.1/i.test(t.url || '') &&
    /folder=/i.test(t.url || '')
)
if (!wb) {
  console.error('no guest')
  process.exit(1)
}
console.log('guest', wb.title, wb.url)

const cdp = connectCdp(wb.webSocketDebuggerUrl)
await cdp.ready
await cdp.send('Runtime.enable')

const probe = await cdp.send('Runtime.evaluate', {
  returnByValue: true,
  awaitPromise: true,
  expression: `(() => {
    const keys = Object.keys(window).filter((k) => /vscode|monaco|workbench|require|product|ipc/i.test(k)).slice(0, 50);
    const hasRequire = typeof window.require === 'function';
    const tabs = Array.from(document.querySelectorAll('.tab')).map((t) => (t.textContent || '').trim());
    const active = (document.querySelector('.tab.active')?.textContent || '').trim();
    const lines = Array.from(document.querySelectorAll('.view-line')).map((n) => n.textContent || '').join('\\n').slice(0, 160);
    return { keys, hasRequire, tabs, active, lines, title: document.title };
  })()`
})
console.log('probe', JSON.stringify(probe?.result?.value, null, 2))

const openViaAmd = await cdp.send('Runtime.evaluate', {
  returnByValue: true,
  awaitPromise: true,
  expression: `(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const load = (id) => new Promise((resolve) => {
      try {
        if (typeof window.require !== 'function') return resolve({ ok: false, reason: 'no-require' });
        window.require([id], (mod) => resolve({ ok: true, keys: Object.keys(mod || {}).slice(0, 20) }), (err) => resolve({ ok: false, reason: String(err) }));
      } catch (e) {
        resolve({ ok: false, reason: String(e) });
      }
    });
    const tries = [
      'vs/platform/commands/common/commands',
      'vs/workbench/services/editor/common/editorService',
      'vs/platform/instantiation/common/serviceCollection',
      'vs/editor/editor.api'
    ];
    const mods = {};
    for (const id of tries) mods[id] = await load(id);

    // Try opening README via command palette path but faster — type + enter quickly
    const before = {
      tabs: Array.from(document.querySelectorAll('.tab')).map((t) => (t.textContent || '').trim()),
      active: (document.querySelector('.tab.active')?.textContent || '').trim()
    };

    // Prefer: existing command channel used by code-server
    let cmdResult = null;
    try {
      const channel = window.vscode?.commands || window._vscode?.commands;
      if (channel?.executeCommand) {
        cmdResult = { has: true };
        await channel.executeCommand('vscode.open', 'file:///C:/Projects/inventory-management/README.md');
        await sleep(400);
      } else {
        cmdResult = { has: false };
      }
    } catch (e) {
      cmdResult = { err: String(e) };
    }

    // Try product configuration / ipcRenderer style open
    let ipcResult = null;
    try {
      if (window.ipcRenderer?.invoke) {
        ipcResult = { has: true };
      } else {
        ipcResult = { has: false, keys: Object.keys(window).filter(k => /ipc|electron/i.test(k)).slice(0, 10) };
      }
    } catch (e) {
      ipcResult = { err: String(e) };
    }

    const after = {
      tabs: Array.from(document.querySelectorAll('.tab')).map((t) => (t.textContent || '').trim()),
      active: (document.querySelector('.tab.active')?.textContent || '').trim(),
      lines: Array.from(document.querySelectorAll('.view-line')).map((n) => n.textContent || '').join('\\n').slice(0, 160),
      title: document.title
    };
    return { mods, cmdResult, ipcResult, before, after };
  })()`
})
console.log('openViaAmd', JSON.stringify(openViaAmd?.result?.value, null, 2))
cdp.ws.close()
