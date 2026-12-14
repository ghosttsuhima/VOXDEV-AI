/**
 * Prove integrated terminal handles Ctrl+C interrupt (and related shortcut hooks).
 */
import http from 'node:http'
import { writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

const CDP_PORT = Number(process.env.CDP_PORT || 9222)
const WORKSPACE = 'C:\\Projects\\inventory-management'
const OUT = join(process.cwd(), 'artifacts', 'terminal-shortcuts-proof.png')
const IDE_URL =
  'http://localhost:5173/?view=ide&folder=' +
  encodeURIComponent('inventory-management') +
  '&path=' +
  encodeURIComponent(WORKSPACE)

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

async function waitFor(predicate, label, timeoutMs = 90000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    const targets = await getJson(`http://127.0.0.1:${CDP_PORT}/json/list`)
    const hit = predicate(targets)
    if (hit) return hit
    await new Promise((r) => setTimeout(r, 700))
  }
  throw new Error(`timeout waiting for ${label}`)
}

async function evalParent(parent, expression, awaitPromise = false) {
  const r = await parent.send('Runtime.evaluate', {
    returnByValue: true,
    awaitPromise,
    expression
  })
  return r?.result?.value
}

let targets = await getJson(`http://127.0.0.1:${CDP_PORT}/json/list`)
let page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl)
if (!page) {
  console.error('prove-terminal-shortcuts:fail no page')
  process.exit(1)
}

const nav = connectCdp(page.webSocketDebuggerUrl)
await nav.ready
await nav.send('Page.enable')
await nav.send('Page.navigate', { url: IDE_URL })
nav.ws.close()

const idePage = await waitFor(
  (list) =>
    list.find((t) => t.type === 'page' && /view=ide/i.test(t.url || '') && t.webSocketDebuggerUrl),
  'ide'
)
await waitFor(
  (list) => list.find((t) => /folder=/i.test(t.url || '') && /127\.0\.0\.1/i.test(t.url || '')),
  'workbench'
)

const parent = connectCdp(idePage.webSocketDebuggerUrl)
await parent.ready
await parent.send('Runtime.enable')
await parent.send('Page.enable')
await parent.send('Input.setIgnoreInputEvents', { ignore: false })

for (let i = 0; i < 50; i++) {
  const ready = await evalParent(parent, `!!document.querySelector('.iwp-xterm-host')`)
  if (ready) break
  await new Promise((r) => setTimeout(r, 400))
}

// Focus terminal + start a long sleep so Ctrl+C has something to interrupt.
const prep = await evalParent(
  parent,
  `(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    window.__voxdevTermOut = '';
    window.__voxdevTermKey = null;
    document.querySelector('.iwp-bottom-actions button[title="New terminal"]')?.click();
    await sleep(500);
    const host = document.querySelector('.iwp-xterm-pane.is-active .iwp-xterm-host, .iwp-xterm-host');
    host?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    host?.querySelector('textarea')?.focus();
    await sleep(200);
    // Queue a long-running command via the same write path Run uses.
    const last = window.__voxdevLastRun;
    // Type Start-Sleep via synthesizing input into the focused textarea is flaky;
    // use electron terminalWrite through a small bridge if exposed — else click-run a sleep scratch.
    return {
      focused: !!(document.activeElement && (document.activeElement.classList.contains('xterm-helper-textarea') || document.activeElement.closest('.iwp-xterm-host'))),
      activeTag: document.activeElement?.tagName || null,
      activeClass: document.activeElement?.className || null,
      shortcutsAttr: document.querySelector('.iwp-xterm-host')?.getAttribute('data-terminal-shortcuts') || null
    };
  })()`,
  true
)
console.log('prove-terminal-shortcuts:prep', prep)

// Start-Sleep 30 via keyboard into terminal
await evalParent(
  parent,
  `(async () => {
    const ta = document.querySelector('.iwp-xterm-pane.is-active textarea.xterm-helper-textarea, textarea.xterm-helper-textarea');
    ta?.focus();
  })()`,
  true
)

async function key(parent, opts) {
  const base = {
    type: 'keyDown',
    windowsVirtualKeyCode: opts.vk,
    code: opts.code,
    key: opts.key,
    modifiers: opts.modifiers || 0,
    text: opts.text,
    unmodifiedText: opts.text
  }
  await parent.send('Input.dispatchKeyEvent', base)
  await parent.send('Input.dispatchKeyEvent', { ...base, type: 'keyUp', text: undefined, unmodifiedText: undefined })
}

// modifiers: 2 = ctrl
const sleepCmd = 'Start-Sleep -Seconds 30'
for (const ch of sleepCmd) {
  await parent.send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    text: ch,
    unmodifiedText: ch,
    key: ch
  })
  await parent.send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key: ch
  })
}
await key(parent, { code: 'Enter', key: 'Enter', vk: 13 })
await new Promise((r) => setTimeout(r, 800))

await evalParent(parent, `window.__voxdevTermKey = null`)

// Ctrl+C
await parent.send('Input.dispatchKeyEvent', {
  type: 'keyDown',
  modifiers: 2,
  code: 'KeyC',
  key: 'c',
  windowsVirtualKeyCode: 67
})
await parent.send('Input.dispatchKeyEvent', {
  type: 'keyUp',
  modifiers: 2,
  code: 'KeyC',
  key: 'c',
  windowsVirtualKeyCode: 67
})

let snap = null
for (let i = 0; i < 40; i++) {
  snap = await evalParent(
    parent,
    `({
      key: window.__voxdevTermKey || null,
      out: (window.__voxdevTermOut || '').replace(/\\x1b\\[[0-9;]*[a-zA-Z]/g, ''),
      shortcuts: document.querySelector('.iwp-xterm-host')?.getAttribute('data-terminal-shortcuts')
    })`
  )
  const out = snap?.out || ''
  if (
    snap?.key === 'ctrl-c-interrupt' ||
    /\^C/.test(out) ||
    /Start-Sleep[\s\S]*\^C|Terminate|canceled|cancelled/i.test(out)
  ) {
    break
  }
  await new Promise((r) => setTimeout(r, 250))
}

// Ctrl+L clear hook
await evalParent(parent, `window.__voxdevTermKey = null`)
await parent.send('Input.dispatchKeyEvent', {
  type: 'keyDown',
  modifiers: 2,
  code: 'KeyL',
  key: 'l',
  windowsVirtualKeyCode: 76
})
await parent.send('Input.dispatchKeyEvent', {
  type: 'keyUp',
  modifiers: 2,
  code: 'KeyL',
  key: 'l',
  windowsVirtualKeyCode: 76
})
await new Promise((r) => setTimeout(r, 400))
const afterL = await evalParent(parent, `window.__voxdevTermKey || null`)

const shot = await parent.send('Page.captureScreenshot', { format: 'png' })
mkdirSync(join(process.cwd(), 'artifacts'), { recursive: true })
writeFileSync(OUT, Buffer.from(shot.data, 'base64'))
parent.ws.close()

console.log('prove-terminal-shortcuts:result', {
  prep,
  interruptKey: snap?.key,
  clearKey: afterL,
  outTail: (snap?.out || '').slice(-500),
  screenshot: OUT
})

// Require the new shortcut wiring to be present + Ctrl+C handler fired (or ^C visible).
const wired = prep?.shortcutsAttr === 'vscode-like'
const ctrlCFired = snap?.key === 'ctrl-c-interrupt' || /\^C/.test(snap?.out || '')
const clearOk = afterL === 'ctrl-l-clear'
if (!wired || !ctrlCFired || !clearOk) {
  console.error('prove-terminal-shortcuts:fail', { wired, ctrlCFired, clearOk })
  process.exit(1)
}

console.log('prove-terminal-shortcuts:ok Ctrl+C interrupt + Ctrl+L clear wired')
process.exit(0)
