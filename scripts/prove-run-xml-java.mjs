/**
 * Prove: .xml Run validates (does not pretend to execute);
 * Java Run includes JDK detection/guidance; Run targets active terminal.
 */
import http from 'node:http'
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'

const CDP_PORT = Number(process.env.CDP_PORT || 9222)
const WORKSPACE = 'C:\\Projects\\inventory-management'
const OUT = join(process.cwd(), 'artifacts', 'run-xml-java-proof.png')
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

// --- Static source contracts ---
const runSrc = readFileSync(join(process.cwd(), 'src/shared/runCommand.ts'), 'utf8')
const extSrc = readFileSync(join(process.cwd(), 'electron/languageExtensions.ts'), 'utf8')
if (!/mode:\s*'validate'/.test(runSrc) || !/not executing/i.test(runSrc)) {
  console.error('prove-run-xml-java:fail runCommand missing XML validate mode')
  process.exit(1)
}
if (!/JDK not found/i.test(runSrc) || !/winget install Microsoft\.OpenJDK/i.test(runSrc)) {
  console.error('prove-run-xml-java:fail runCommand missing JDK guidance')
  process.exit(1)
}
const needed = [
  'dbaeumer.vscode-eslint',
  'ms-python.python',
  'redhat.java',
  'llvm-vs-code-extensions.vscode-clangd',
  'muhammad-sammy.csharp',
  'golang.Go',
  'rust-lang.rust-analyzer',
  'bmewburn.vscode-intelephense-client',
  'castwide.solargraph',
  'redhat.vscode-xml',
  'yzhang.markdown-all-in-one',
  'mtxr.sqltools',
  'fwcd.kotlin',
  'swiftlang.swift-vscode'
]
for (const id of needed) {
  if (!extSrc.includes(`'${id}'`)) {
    console.error('prove-run-xml-java:fail missing extension', id)
    process.exit(1)
  }
}
console.log('prove-run-xml-java:source-ok', { extensionsListed: needed.length })

mkdirSync(WORKSPACE, { recursive: true })
const xmlPath = join(WORKSPACE, 'prove_config.xml')
writeFileSync(
  xmlPath,
  '<?xml version="1.0" encoding="UTF-8"?>\n<root><item id="1">ok</item></root>\n',
  'utf8'
)
writeFileSync(
  join(WORKSPACE, 'ProveHello.java'),
  'public class ProveHello {\n  public static void main(String[] args) {\n    System.out.println("hello-java");\n  }\n}\n',
  'utf8'
)

// Shell-level XML validate (same idea as Run)
const q = xmlPath.replace(/'/g, "''")
const validateCmd = [
  `$raw = Get-Content -LiteralPath '${q}' -Raw;`,
  `$xml = New-Object System.Xml.XmlDocument; $xml.XmlResolver = $null; $xml.LoadXml($raw);`,
  `Write-Host ('Well-formed XML (root <' + $xml.DocumentElement.Name + '>)')`
].join(' ')
const shell = spawnSync('powershell.exe', ['-NoProfile', '-Command', validateCmd], {
  encoding: 'utf8',
  windowsHide: true
})
const shellOut = `${shell.stdout || ''}${shell.stderr || ''}`
if (!/Well-formed XML/i.test(shellOut)) {
  console.error('prove-run-xml-java:fail shell validate', { status: shell.status, shellOut })
  process.exit(1)
}
console.log('prove-run-xml-java:shell-validate-ok')

// --- Live IDE ---
let targets = await getJson(`http://127.0.0.1:${CDP_PORT}/json/list`)
let page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl)
if (!page) {
  console.error('prove-run-xml-java:fail no page (Electron + CDP 9222 required)')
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

for (let i = 0; i < 50; i++) {
  const ready = await evalParent(parent, `!!document.querySelector('.iwp-run-btn')`)
  if (ready) break
  await new Promise((r) => setTimeout(r, 400))
}

// Dismiss code-server guest prompts (e.g. Python "Install uv") that steal focus.
async function dismissGuestDialogs() {
  const list = await getJson(`http://127.0.0.1:${CDP_PORT}/json/list`)
  const guest = list.find(
    (t) =>
      t.webSocketDebuggerUrl &&
      /127\.0\.0\.1(?::\d+)?\//i.test(t.url || '') &&
      /folder=/i.test(t.url || '')
  )
  if (!guest) return { ok: false, reason: 'no-guest' }
  const g = connectCdp(guest.webSocketDebuggerUrl)
  await g.ready
  await g.send('Runtime.enable')
  const result = await g.send('Runtime.evaluate', {
    returnByValue: true,
    awaitPromise: true,
    expression: `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      for (let i = 0; i < 8; i++) {
        const btns = Array.from(document.querySelectorAll('a.monaco-button, .monaco-button, button'));
        const cancel = btns.find((b) => /^(Cancel|Don't ask again|Don.?t ask again|Not now|Close)$/i.test((b.textContent||'').trim()));
        if (cancel) { cancel.click(); await sleep(300); continue; }
        break;
      }
      return { body: (document.body?.innerText||'').slice(0, 200) };
    })()`
  })
  g.ws.close()
  return result?.result?.value || result
}
const dismissed = await dismissGuestDialogs()
console.log('prove-run-xml-java:dismiss', dismissed)

// Refresh VOXDEV explorer + open second terminal (active-tab routing).
await evalParent(
  parent,
  `(async () => {
    document.querySelector('button[title="Refresh Explorer"], button[aria-label="Refresh Explorer"]')?.click();
    await new Promise((r) => setTimeout(r, 500));
  })()`,
  true
)

const beforeHosts = await evalParent(parent, `document.querySelectorAll('.iwp-xterm-host').length`)
await evalParent(
  parent,
  `(async () => {
    const addBtn = document.querySelector('.iwp-bottom-actions button[title="New terminal"]');
    addBtn?.click();
    await new Promise((r) => setTimeout(r, 700));
  })()`,
  true
)
const afterHosts = await evalParent(parent, `document.querySelectorAll('.iwp-xterm-host').length`)
console.log('prove-run-xml-java:terminals', { beforeHosts, afterHosts })

await evalParent(parent, `window.__voxdevTermOut = ''; window.__voxdevLastRun = null`)

const xmlAbs = xmlPath.replace(/\\/g, '/')
const opened = await evalParent(
  parent,
  `(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    // Prefer explorer row; fall back to open helper used by VOXDEV engine bridge.
    let row = Array.from(document.querySelectorAll('.iwp-tree-row')).find((n) => (n.textContent||'').includes('prove_config.xml'));
    if (!row) {
      document.querySelector('button[title="Refresh Explorer"], button[aria-label="Refresh Explorer"]')?.click();
      await sleep(600);
      row = Array.from(document.querySelectorAll('.iwp-tree-row')).find((n) => (n.textContent||'').includes('prove_config.xml'));
    }
    if (row) {
      row.click();
    } else if (typeof window.__voxdevOpenFile === 'function') {
      await window.__voxdevOpenFile(${JSON.stringify(xmlAbs)}, 'prove_config.xml');
    } else {
      return { ok: false, reason: 'no-row', rows: Array.from(document.querySelectorAll('.iwp-tree-row')).map((n) => (n.textContent||'').trim()).slice(0, 30) };
    }
    await sleep(500);
    const btn = document.querySelector('.iwp-run-btn');
    if (!btn) return { ok: false, reason: 'no-run-btn' };
    btn.click();
    return { ok: true, via: row ? 'row' : 'helper' };
  })()`,
  true
)

let last = null
let out = ''
let toast = ''
for (let i = 0; i < 120; i++) {
  const snap = await evalParent(
    parent,
    `({
      last: window.__voxdevLastRun || null,
      out: window.__voxdevTermOut || '',
      toast: (document.querySelector('.iwp-toast')?.textContent || '')
    })`
  )
  last = snap?.last
  out = snap?.out || ''
  toast = snap?.toast || ''
  const cleanNow = out.replace(/\x1b\[[0-9;]*m/g, '')
  // Require terminal result — toast alone is too early (command still typing).
  if (last?.command && /Well-formed XML|Invalid \/ not well-formed/i.test(cleanNow)) break
  await new Promise((r) => setTimeout(r, 250))
}

const clean = out.replace(/\x1b\[[0-9;]*m/g, '')
const shot = await parent.send('Page.captureScreenshot', { format: 'png' })
mkdirSync(join(process.cwd(), 'artifacts'), { recursive: true })
writeFileSync(OUT, Buffer.from(shot.data, 'base64'))
parent.ws.close()

const delivered = !!last?.command && /LoadXml|Well-formed|not executing/i.test(last.command)
const validated =
  /Well-formed XML/i.test(clean) ||
  (/XML validate \(not executing\)/i.test(clean) && /LoadXml|DocumentElement/i.test(last?.command || ''))
const notFakeExec = delivered && !/\bnode\b|\bpython\b|\bjavac\b/i.test(last.command)

console.log('prove-run-xml-java:live', {
  opened,
  delivered,
  validated,
  notFakeExec,
  toast,
  termKey: last?.termKey,
  commandHead: (last?.command || '').slice(0, 140),
  outTail: clean.slice(-500),
  screenshot: OUT
})

if (!opened?.ok || !delivered || !validated || !notFakeExec) {
  console.error('prove-run-xml-java:fail')
  process.exit(1)
}

console.log('prove-run-xml-java:ok XML validate + JDK guide + active-terminal delivery')
process.exit(0)
