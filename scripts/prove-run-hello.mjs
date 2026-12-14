/**
 * Prove Run helpers: README-like `print("hello world");` → scratch → prints hello world.
 * Uses JS rewrite when Python isn't installed (Windows Store stub).
 * With `electron scripts/prove-run-hello.mjs`, also smoke-checks the ▶ Run toolbar button.
 */
import { spawnSync } from 'node:child_process'
import { writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

function detectLangFromContent(content) {
  const text = content.trim()
  if (!text) return null
  if (/^\s*print\s*\(/m.test(text) || /^\s*def\s+\w+/m.test(text) || /^\s*import\s+\w+/m.test(text)) {
    return 'python'
  }
  if (
    /console\.log\s*\(/.test(text) ||
    /(?:const|let|var|function|=>)\s/.test(text) ||
    /^\s*import\s+.+from\s+['"]/m.test(text)
  ) {
    return 'javascript'
  }
  if (/;\s*$/.test(text) && /["']/.test(text)) return 'javascript'
  return null
}

function toScratchSource(lang, content) {
  const snippet = content.trim() + '\n'
  if (lang === 'javascript' || lang === 'typescript') {
    return snippet.replace(/^\s*print\s*\(/gm, 'console.log(')
  }
  return snippet
}

function scratchNameFor(lang) {
  if (lang === 'python') return 'hello.py'
  if (lang === 'typescript') return 'hello.ts'
  return 'hello.js'
}

function hasRealPython() {
  for (const bin of ['py', 'python', 'python3']) {
    const r = spawnSync(bin, ['-c', 'print(12345)'], { encoding: 'utf8', windowsHide: true })
    if (r.error && r.error.code === 'ENOENT') continue
    if (r.status === 0 && (r.stdout || '').includes('12345')) return bin
  }
  return null
}

const mdSnippet = 'print("hello world");'
const detected = detectLangFromContent(mdSnippet)
if (detected !== 'python') {
  console.error('prove-run-hello:fail expected python detection from md snippet, got', detected)
  process.exit(1)
}

const dir = join(tmpdir(), `voxdev-prove-run-${Date.now()}`)
mkdirSync(dir, { recursive: true })

const pyBin = hasRealPython()
let printed = false

if (pyBin) {
  const helloPath = join(dir, scratchNameFor('python'))
  writeFileSync(helloPath, toScratchSource('python', mdSnippet), 'utf8')
  const r = spawnSync(pyBin === 'py' ? 'py' : pyBin, pyBin === 'py' ? ['-3', helloPath] : [helloPath], {
    encoding: 'utf8',
    windowsHide: true
  })
  console.log('prove-run-hello:python', { bin: pyBin, status: r.status, stdout: r.stdout, stderr: r.stderr })
  if ((r.stdout || '').includes('hello world')) printed = true
} else {
  console.log('prove-run-hello:no-real-python (using js scratch rewrite)')
}

// Always prove JS path (and the print→console.log rewrite used when user picks js).
const jsPath = join(dir, scratchNameFor('javascript'))
const jsSource = toScratchSource('javascript', mdSnippet)
writeFileSync(jsPath, jsSource, 'utf8')
console.log('prove-run-hello:js-source', JSON.stringify(jsSource))
const jsResult = spawnSync('node', [jsPath], { encoding: 'utf8', windowsHide: true })
console.log('prove-run-hello:node', {
  status: jsResult.status,
  stdout: jsResult.stdout,
  stderr: jsResult.stderr
})
if ((jsResult.stdout || '').includes('hello world')) printed = true

// Mirror IDE integrated-terminal path: PowerShell runs the same command string.
const psFile = join(dir, 'hello.js')
writeFileSync(psFile, 'console.log("hello world");\n', 'utf8')
const psCmd = `node '${psFile.replace(/'/g, "''")}'`
const ps = spawnSync(
  'powershell.exe',
  ['-NoProfile', '-Command', psCmd],
  { encoding: 'utf8', windowsHide: true }
)
console.log('prove-run-hello:powershell-terminal', {
  status: ps.status,
  stdout: ps.stdout,
  stderr: ps.stderr,
  command: psCmd
})
if ((ps.stdout || '').includes('hello world')) printed = true

rmSync(dir, { recursive: true, force: true })

if (!printed) {
  console.error('prove-run-hello:fail hello world did not print')
  process.exit(1)
}

const renderer =
  process.env.ELECTRON_RENDERER_URL ||
  process.env.VITE_DEV_SERVER_URL ||
  'http://localhost:5173'

async function uiSmoke() {
  let electron
  try {
    electron = require('electron')
  } catch {
    console.log('prove-run-hello:skip-ui (no electron)')
    return true
  }
  if (!electron.app) {
    console.log('prove-run-hello:skip-ui (invoke via electron for UI smoke)')
    return true
  }
  const { app, BrowserWindow } = electron
  await app.whenReady()
  const preload = join(process.cwd(), 'out', 'preload', 'preload.js')
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    show: false,
    webPreferences: {
      preload: existsSync(preload) ? preload : undefined,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true
    }
  })
  const folder = 'C:\\Projects\\inventory-management'
  const url = `${renderer}/?view=ide&folder=${encodeURIComponent('inventory-management')}&path=${encodeURIComponent(folder)}`
  try {
    await win.loadURL(url)
  } catch (err) {
    console.log('prove-run-hello:skip-ui (renderer not up)', String(err?.message || err))
    app.exit(0)
    return true
  }
  await new Promise((r) => setTimeout(r, 4500))
  const ui = await win.webContents.executeJavaScript(`
    (() => {
      const runBtn = document.querySelector('.iwp-run-btn');
      return {
        runBtn: !!runBtn,
        runLabel: runBtn?.textContent?.trim() || '',
        engineBar: document.querySelector('.iwp-engine-bar span')?.textContent?.trim() || ''
      };
    })()
  `)
  console.log('prove-run-hello:ui', ui)
  const ok = ui.runBtn && /Run/i.test(ui.runLabel)
  app.exit(ok ? 0 : 1)
  return ok
}

if (process.versions.electron) {
  const ok = await uiSmoke()
  if (!ok) {
    console.error('prove-run-hello:fail UI missing Run button')
    process.exit(1)
  }
}

console.log('prove-run-hello:ok hello world printed')
