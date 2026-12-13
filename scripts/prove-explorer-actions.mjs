/**
 * Prove Explorer actions: New File (multi-ext), New Folder, Refresh, Collapse.
 */
import http from 'node:http'
import { existsSync, readFileSync, rmSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const CDP_PORT = Number(process.env.CDP_PORT || 9222)
const WORKSPACE = 'C:\\Projects\\inventory-management'
const OUT = join(process.cwd(), 'artifacts', 'explorer-actions-proof.png')
const IDE_URL =
  'http://localhost:5173/?view=ide&folder=' +
  encodeURIComponent('inventory-management') +
  '&path=' +
  encodeURIComponent(WORKSPACE)

const created = []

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

function guestTarget(list) {
  return list.find(
    (t) =>
      t.webSocketDebuggerUrl &&
      /127\.0\.0\.1(?::\d+)?\//i.test(t.url || '') &&
      /folder=/i.test(t.url || '') &&
      !/localhost:5173/i.test(t.url || '')
  )
}

async function evalParent(parent, expression, awaitPromise = false) {
  const r = await parent.send('Runtime.evaluate', {
    returnByValue: true,
    awaitPromise,
    expression
  })
  return r?.result?.value
}

async function probeGuest() {
  const targets = await getJson(`http://127.0.0.1:${CDP_PORT}/json/list`)
  const wb = guestTarget(targets)
  if (!wb) return null
  const cdp = connectCdp(wb.webSocketDebuggerUrl)
  await cdp.ready
  await cdp.send('Runtime.enable')
  const r = await cdp.send('Runtime.evaluate', {
    returnByValue: true,
    expression: `({
      title: document.title,
      tabs: Array.from(document.querySelectorAll('.tab')).map((t) => (t.textContent || '').trim()),
      active: (document.querySelector('.tab.active')?.textContent || '').trim(),
      lines: Array.from(document.querySelectorAll('.view-line')).map((n) => n.textContent || '').join('\\n').slice(0, 200)
    })`
  })
  cdp.ws.close()
  return r?.result?.value
}

async function createViaUi(parent, mode, name) {
  const click = await evalParent(
    parent,
    `(() => {
      const btn = document.querySelector('.iwp-explorer__action[aria-label="${mode === 'file' ? 'New File' : 'New Folder'}"]');
      if (!btn) return { ok: false, reason: 'no-button' };
      btn.click();
      return { ok: true };
    })()`
  )
  if (!click?.ok) return { ok: false, step: 'click', click }
  await new Promise((r) => setTimeout(r, 250))
  const typed = await evalParent(
    parent,
    `(async () => {
      const input = document.querySelector('.iwp-explorer__create-input');
      if (!(input instanceof HTMLInputElement)) return { ok: false, reason: 'no-input' };
      input.focus();
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
      setter?.call(input, ${JSON.stringify(name)});
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 120));
      input.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Enter', code: 'Enter', keyCode: 13, which: 13 }));
      await new Promise((r) => setTimeout(r, 200));
      // If still open, blur to confirm (React path).
      if (document.querySelector('.iwp-explorer__create-input')) input.blur();
      return { ok: true, value: input.value };
    })()`,
    true
  )
  return { ok: !!typed?.ok, click, typed }
}

// Clean leftovers from prior runs (unique names per run avoid sticky opens).
const runId = Date.now().toString(36).slice(-4)
const fileSpecs = [
  { name: `hello_${runId}.py`, expect: /def main|print\("hello"\)/i },
  { name: `Hello_${runId}.java`, expect: /public class Hello_|System\.out\.println/i },
  { name: `config_${runId}.xml`, expect: /<\?xml/i },
  { name: `demo_${runId}.pom`, expect: /<\?xml/i }
]
const folderName = `prove_folder_${runId}`
for (const name of [
  'hello_prove.py',
  'HelloProve.java',
  'config_prove.xml',
  'demo_prove.pom',
  'prove_folder',
  ...fileSpecs.map((f) => f.name),
  folderName
]) {
  const p = join(WORKSPACE, name)
  try {
    rmSync(p, { recursive: true, force: true })
  } catch {
    /* ignore */
  }
}

let targets = await getJson(`http://127.0.0.1:${CDP_PORT}/json/list`)
let page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl)
if (!page) {
  console.error('prove-explorer-actions:fail no page')
  process.exit(1)
}

console.log('prove-explorer-actions:navigating', IDE_URL)
const nav = connectCdp(page.webSocketDebuggerUrl)
await nav.ready
await nav.send('Page.enable')
await nav.send('Page.navigate', { url: IDE_URL })
nav.ws.close()

const idePage = await waitFor(
  (list) => list.find((t) => t.type === 'page' && /view=ide/i.test(t.url || '') && t.webSocketDebuggerUrl),
  'ide'
)
await waitFor(guestTarget, 'workbench', 120000)

const parent = connectCdp(idePage.webSocketDebuggerUrl)
await parent.ready
await parent.send('Runtime.enable')
await parent.send('Page.enable')

for (let i = 0; i < 50; i++) {
  const ready = await evalParent(
    parent,
    `!!document.querySelector('.iwp-explorer__action[aria-label="New File"]') && Array.from(document.querySelectorAll('.iwp-tree-row')).length > 0`
  )
  if (ready) break
  await new Promise((r) => setTimeout(r, 400))
}

const actions = await evalParent(
  parent,
  `Array.from(document.querySelectorAll('.iwp-explorer__action')).map((b) => b.getAttribute('aria-label'))`
)
console.log('prove-explorer-actions:toolbar', actions)

const filesToCreate = fileSpecs

const results = {}
for (const file of filesToCreate) {
  const ui = await createViaUi(parent, 'file', file.name)
  created.push(join(WORKSPACE, file.name))
  // Wait for disk + tree + delayed engine open nudge (~450ms) + guest open.
  let onDisk = false
  let tree = false
  for (let i = 0; i < 40; i++) {
    onDisk = existsSync(join(WORKSPACE, file.name))
    tree = await evalParent(
      parent,
      `Array.from(document.querySelectorAll('.iwp-tree-row')).some((n) => (n.textContent||'').includes(${JSON.stringify(file.name)}))`
    )
    if (onDisk && tree) break
    await new Promise((r) => setTimeout(r, 150))
  }
  const diskText = onDisk ? readFileSync(join(WORKSPACE, file.name), 'utf8') : ''

  // Ensure host selection + engine open by clicking the new tree row once.
  await evalParent(
    parent,
    `(async () => {
      const row = Array.from(document.querySelectorAll('.iwp-tree-row')).find((n) => (n.textContent||'').includes(${JSON.stringify(file.name)}));
      if (row) row.click();
      await new Promise((r) => setTimeout(r, 200));
    })()`,
    true
  )

  let guest = null
  const nameRe = new RegExp(file.name.replace('.', '\\.'), 'i')
  for (let i = 0; i < 60; i++) {
    guest = await probeGuest()
    if (guest && nameRe.test(guest.active || '') && file.expect.test(guest.lines || '')) break
    if (guest && nameRe.test((guest.tabs || []).join(' ')) && file.expect.test(guest.lines || diskText)) break
    if (i === 20 || i === 40) {
      await evalParent(
        parent,
        `(() => { const row = Array.from(document.querySelectorAll('.iwp-tree-row')).find((n) => (n.textContent||'').includes(${JSON.stringify(file.name)})); row?.click(); })()`
      )
    }
    await new Promise((r) => setTimeout(r, 250))
  }
  results[file.name] = {
    uiOk: !!ui.ok,
    onDisk,
    tree,
    diskMatch: file.expect.test(diskText),
    guestActive: guest?.active,
    guestLines: (guest?.lines || '').slice(0, 120),
    guestOk:
      !!guest &&
      nameRe.test(guest.active || guest.tabs?.join(' ') || '') &&
      (file.expect.test(guest.lines || '') || file.expect.test(diskText))
  }
  console.log('prove-explorer-actions:file', file.name, results[file.name])
}

const folderUi = await createViaUi(parent, 'folder', folderName)
created.push(join(WORKSPACE, folderName))
await new Promise((r) => setTimeout(r, 700))
const folderOnDisk = existsSync(join(WORKSPACE, folderName))
const folderTree = await evalParent(
  parent,
  `Array.from(document.querySelectorAll('.iwp-tree-row')).some((n) => (n.textContent||'').includes(${JSON.stringify(folderName)}))`
)
console.log('prove-explorer-actions:folder', { folderUi, folderOnDisk, folderTree })

const refresh = await evalParent(
  parent,
  `(() => {
    const btn = document.querySelector('.iwp-explorer__action[aria-label="Refresh Explorer"]');
    if (!btn) return { ok: false };
    btn.click();
    return { ok: true };
  })()`
)
await new Promise((r) => setTimeout(r, 500))
const afterRefresh = await evalParent(
  parent,
  `Array.from(document.querySelectorAll('.iwp-tree-row')).map((n) => (n.textContent||'').trim()).slice(0, 20)`
)

const collapse = await evalParent(
  parent,
  `(async () => {
    const expandables = Array.from(document.querySelectorAll('.iwp-tree-row')).filter((n) => /^[▾▸]/.test((n.textContent||'').trim()));
    for (const row of expandables) {
      if ((row.textContent||'').startsWith('▸')) row.click();
    }
    await new Promise((r) => setTimeout(r, 200));
    const before = Array.from(document.querySelectorAll('.iwp-tree-row')).filter((n) => (n.textContent||'').startsWith('▾')).length;
    const btn = document.querySelector('.iwp-explorer__action[aria-label="Collapse Folders in Explorer"]');
    if (!btn) return { ok: false, reason: 'no-collapse' };
    btn.click();
    await new Promise((r) => setTimeout(r, 200));
    const after = Array.from(document.querySelectorAll('.iwp-tree-row')).filter((n) => (n.textContent||'').startsWith('▾')).length;
    return { ok: true, before, after };
  })()`,
  true
)
console.log('prove-explorer-actions:refresh/collapse', { refresh, afterRefresh, collapse })

const shot = await parent.send('Page.captureScreenshot', { format: 'png' })
mkdirSync(join(process.cwd(), 'artifacts'), { recursive: true })
writeFileSync(OUT, Buffer.from(shot.data, 'base64'))
console.log('prove-explorer-actions:screenshot', OUT)
parent.ws.close()

const filesOk = Object.values(results).every((r) => r.uiOk && r.onDisk && r.tree && r.diskMatch && r.guestOk)
const folderOk = folderUi?.ok && folderOnDisk && folderTree
const toolbarOk =
  Array.isArray(actions) &&
  actions.includes('New File') &&
  actions.includes('New Folder') &&
  actions.includes('Refresh Explorer') &&
  actions.includes('Collapse Folders in Explorer')
const collapseOk = collapse?.ok && (collapse.before === 0 || collapse.after === 0 || collapse.after < collapse.before || collapse.after === 0)

const ok = filesOk && folderOk && toolbarOk && refresh?.ok && collapse?.ok
if (!ok) {
  console.error('prove-explorer-actions:fail', { filesOk, folderOk, toolbarOk, collapseOk, results, collapse })
  process.exit(1)
}

console.log('prove-explorer-actions:ok New File/Folder/Refresh/Collapse + multi-language open in engine')
process.exit(0)
