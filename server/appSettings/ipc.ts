import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  Notification,
  shell,
  Tray,
  type IpcMainInvokeEvent,
  type OpenDialogOptions
} from 'electron'
import { execFile } from 'child_process'
import { existsSync, readFileSync, statSync, writeFileSync } from 'fs'
import { readdir, stat } from 'fs/promises'
import { basename, extname, join } from 'path'
import icon from '../../resources/icon.png?asset'
import {
  REQUIRED_DOMAINS,
  type BackendPrefs,
  type CodebaseStats,
  type DiagnosticResult,
  type GitInfo,
  type ImportedEditorSettings,
  type VoiceOption
} from '../../shared/appPrefs'
import { getPrefs, readUsage, resetUsage, savePrefs } from './store'
import { clearIgnoreCache, forgetSessionApprovals, IGNORE_FILE, isIgnored } from '../ai/tools/policy'
import { ownCodebaseRoot } from '../ai/tools/codebase'
import { SKIP_DIRS } from '../ai/tools/workspaceFs'
import { builtinRules, projectRuleFiles } from '../ai/loadRules'
import { elevenLabsKeyCandidates } from '../ai/tts'
import { elevenLabsVoiceId } from '../ai/elevenlabsEnv'
import {
  getElevenLabsFileKey,
  getVoiceApiKey,
  hasProviderApiKey,
  listSavedAgents,
  upsertSavedAgent
} from '../ai-settings/store'
import { updateWorkbenchUserSettings } from '../voxdevBranding'
import { startWindowsWake, stopWindowsWake } from '../wake/windowsWake'

const DOCS_URL = 'https://github.com/ghosttsuhima/VOXDEV-AI'

let tray: Tray | null = null
let openHome: () => BrowserWindow = () => new BrowserWindow()
const liveNotifications = new Set<Notification>()

function focusWindow(win: BrowserWindow): void {
  if (win.isDestroyed()) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

function frontWindow(): BrowserWindow {
  return BrowserWindow.getAllWindows().find((win) => !win.isDestroyed()) ?? openHome()
}

function syncTray(show: boolean): void {
  if (!show) {
    tray?.destroy()
    tray = null
    return
  }
  if (tray) return
  tray = new Tray(nativeImage.createFromPath(icon).resize({ width: 16, height: 16 }))
  tray.setToolTip('VOXDEV AI')
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open VOXDEV', click: () => focusWindow(frontWindow()) },
      { label: 'New Window', click: () => focusWindow(openHome()) },
      {
        label: 'Settings',
        click: () => {
          const win = frontWindow()
          focusWindow(win)
          const send = (): void => win.webContents.send('settings:open', {})
          if (win.webContents.isLoading()) win.webContents.once('did-finish-load', send)
          else send()
        }
      },
      { type: 'separator' },
      { label: 'Quit', click: () => app.quit() }
    ])
  )
  tray.on('click', () => focusWindow(frontWindow()))
}

export function trayKeepsAppAlive(): boolean {
  return tray !== null
}

function applySideEffects(prefs: BackendPrefs): void {
  syncTray(prefs.trayIcon)
  if (prefs.voiceChat && prefs.wakeWord) startWindowsWake()
  else stopWindowsWake()
  updateWorkbenchUserSettings(join(app.getPath('userData'), 'code-server-data'))
}

function rootOf(root?: string): string {
  const value = typeof root === 'string' ? root.trim() : ''
  return value && existsSync(value) ? value : ownCodebaseRoot()
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

async function openDialog(event: IpcMainInvokeEvent, options: OpenDialogOptions): Promise<string> {
  const win = BrowserWindow.fromWebContents(event.sender)
  const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
  return result.canceled ? '' : (result.filePaths[0] ?? '')
}

async function checkDomain({ host, label }: { host: string; label: string }): Promise<DiagnosticResult> {
  const started = Date.now()
  try {
    const res = await fetch(`https://${host}/`, {
      method: 'HEAD',
      redirect: 'manual',
      signal: AbortSignal.timeout(8000)
    })
    // Any HTTP answer proves the host is reachable.
    return { host, label, ok: res.status < 500, ms: Date.now() - started, detail: `HTTP ${res.status}` }
  } catch (error) {
    const cause = (error as { cause?: { code?: string } }).cause?.code
    const timedOut = error instanceof Error && error.name === 'TimeoutError'
    return {
      host,
      label,
      ok: false,
      ms: Date.now() - started,
      detail: timedOut ? 'Timed out' : cause || message(error)
    }
  }
}

async function codebaseStats(root: string): Promise<CodebaseStats> {
  clearIgnoreCache()
  const out: CodebaseStats = { root, files: 0, ignored: 0, bytes: 0, truncated: false }
  const queue = [root]
  const limit = 20000
  while (queue.length) {
    const dir = queue.shift() as string
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      continue
    }
    const sizes: Promise<void>[] = []
    for (const entry of entries) {
      if (out.files + out.ignored >= limit) {
        out.truncated = true
        break
      }
      const full = join(dir, entry.name)
      if (entry.isDirectory() && SKIP_DIRS.has(entry.name)) continue
      if (isIgnored(root, full)) {
        out.ignored += 1
        continue
      }
      if (entry.isDirectory()) queue.push(full)
      else if (entry.isFile()) {
        out.files += 1
        sizes.push(
          stat(full).then(
            (info) => {
              out.bytes += info.size
            },
            () => undefined
          )
        )
      }
    }
    await Promise.all(sizes)
    if (out.truncated) break
  }
  return out
}

function git(args: string[], cwd?: string): Promise<{ ok: boolean; out: string }> {
  return new Promise((resolve) => {
    execFile('git', args, { cwd, timeout: 8000, windowsHide: true }, (error, stdout) =>
      resolve({ ok: !error, out: String(stdout ?? '').trimEnd() })
    )
  })
}

async function gitInfo(root: string): Promise<GitInfo> {
  const info: GitInfo = { installed: false, version: '', isRepo: false, root, branch: '', remote: '', changes: [] }
  const version = await git(['--version'])
  if (!version.ok) return info
  info.installed = true
  info.version = version.out.replace(/^git version /, '')
  const top = await git(['rev-parse', '--show-toplevel'], root)
  if (!top.ok) return info
  info.isRepo = true
  info.root = top.out
  const [branch, remote, status] = await Promise.all([
    git(['branch', '--show-current'], root),
    git(['remote', 'get-url', 'origin'], root),
    git(['status', '--porcelain'], root)
  ])
  info.branch = branch.out || '(detached HEAD)'
  // Never surface credentials embedded in a remote URL.
  info.remote = remote.ok ? remote.out.replace(/\/\/[^/@]+@/, '//') : ''
  info.changes = status.out ? status.out.split(/\r?\n/).slice(0, 200) : []
  return info
}

async function listVoices(): Promise<VoiceOption[]> {
  const fallback = { id: elevenLabsVoiceId(), name: 'Default' }
  for (const key of elevenLabsKeyCandidates(getVoiceApiKey(), getElevenLabsFileKey())) {
    try {
      const res = await fetch('https://api.elevenlabs.io/v1/voices', {
        headers: { 'xi-api-key': key },
        signal: AbortSignal.timeout(8000)
      })
      if (!res.ok) continue
      const data = (await res.json()) as { voices?: { voice_id?: string; name?: string }[] }
      const voices = (data.voices ?? [])
        .filter((voice) => voice.voice_id)
        .map((voice) => ({ id: voice.voice_id as string, name: voice.name || (voice.voice_id as string) }))
      if (!voices.length) continue
      return voices.some((voice) => voice.id === fallback.id) ? voices : [fallback, ...voices]
    } catch {
      /* try the next key */
    }
  }
  return [fallback]
}

/** VS Code settings files allow comments and trailing commas. */
function parseJsonc(text: string): Record<string, unknown> {
  const stripped = text
    .replace(/^\uFEFF/, '')
    .replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_all, str?: string) => str ?? '')
    .replace(/("(?:\\.|[^"\\])*")|,(\s*[}\]])/g, (_all, str?: string, end?: string) => str ?? end ?? '')
  return JSON.parse(stripped) as Record<string, unknown>
}

function importVscode(): { ok: boolean; settings?: ImportedEditorSettings; error?: string } {
  const base = app.getPath('appData')
  const file = ['Code', 'Code - Insiders', 'VSCodium']
    .map((name) => join(base, name, 'User', 'settings.json'))
    .find((path) => existsSync(path))
  if (!file) return { ok: false, error: 'No VS Code settings were found on this computer.' }
  let raw: Record<string, unknown>
  try {
    raw = parseJsonc(readFileSync(file, 'utf8'))
  } catch {
    return { ok: false, error: 'Could not read the VS Code settings file.' }
  }
  const out: ImportedEditorSettings = {}
  const bool = (key: string, target: 'editorMinimap' | 'editorFormatOnSave' | 'editorStickyScroll'): void => {
    if (typeof raw[key] === 'boolean') out[target] = raw[key] as boolean
  }
  if (typeof raw['editor.fontSize'] === 'number') out.codeFontSize = Math.round(raw['editor.fontSize'])
  if (typeof raw['editor.tabSize'] === 'number') out.editorTabSize = raw['editor.tabSize']
  if (typeof raw['editor.fontFamily'] === 'string') out.codeFontFamily = raw['editor.fontFamily']
  if (typeof raw['editor.wordWrap'] === 'string') out.editorWordWrap = raw['editor.wordWrap'] !== 'off'
  if (typeof raw['files.autoSave'] === 'string') out.editorAutoSave = raw['files.autoSave'] !== 'off'
  bool('editor.minimap.enabled', 'editorMinimap')
  bool('editor.formatOnSave', 'editorFormatOnSave')
  bool('editor.stickyScroll.enabled', 'editorStickyScroll')
  const lines = raw['editor.lineNumbers']
  if (lines === 'on' || lines === 'off' || lines === 'relative') out.editorLineNumbers = lines
  const cursor = raw['editor.cursorStyle']
  if (cursor === 'line' || cursor === 'block' || cursor === 'underline') out.editorCursorStyle = cursor
  const space = raw['editor.renderWhitespace']
  if (space === 'none' || space === 'selection' || space === 'all') out.editorRenderWhitespace = space
  if (!Object.keys(out).length) {
    return { ok: false, error: 'VS Code has no customized editor settings to import.' }
  }
  return { ok: true, settings: out }
}

export function registerAppSettingsIpc(createHome: () => BrowserWindow): void {
  openHome = createHome
  applySideEffects(getPrefs())
  app.on('will-quit', () => syncTray(false))

  ipcMain.handle('settings:sync', (_event, raw: unknown) => {
    const before = getPrefs()
    const next = savePrefs(raw)
    if (
      JSON.stringify(before.commandAllowlist) !== JSON.stringify(next.commandAllowlist) ||
      JSON.stringify(before.fetchAllowlist) !== JSON.stringify(next.fetchAllowlist)
    ) {
      forgetSessionApprovals()
    }
    clearIgnoreCache()
    applySideEffects(next)
  })

  ipcMain.handle('settings:notify', (event, payload: { title?: string; body?: string; force?: boolean }) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!Notification.isSupported()) return false
    if (!payload?.force && win?.isFocused()) return false
    const note = new Notification({
      title: String(payload?.title || 'VOXDEV AI').slice(0, 120),
      body: String(payload?.body || '').slice(0, 240),
      icon,
      silent: true
    })
    liveNotifications.add(note)
    const release = (): void => void liveNotifications.delete(note)
    note.on('close', release)
    note.on('click', () => {
      release()
      if (win) focusWindow(win)
    })
    setTimeout(release, 60000).unref()
    note.show()
    return true
  })

  ipcMain.on('settings:zoom', (event, factor: number) => {
    if (typeof factor === 'number' && Number.isFinite(factor)) {
      event.sender.setZoomFactor(Math.min(2, Math.max(0.6, factor)))
    }
  })

  ipcMain.handle('settings:copy', (_event, text: string) => {
    clipboard.writeText(String(text ?? ''))
  })

  ipcMain.handle('settings:open-external', async (_event, url: string) => {
    try {
      const parsed = new URL(url)
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false
      await shell.openExternal(parsed.toString())
      return true
    } catch {
      return false
    }
  })

  ipcMain.handle('settings:open-docs', async () => {
    await shell.openExternal(DOCS_URL)
    return true
  })

  ipcMain.handle('settings:reveal', (_event, path: string) => {
    if (typeof path === 'string' && existsSync(path)) shell.showItemInFolder(path)
  })

  ipcMain.handle('settings:usage', () => readUsage())
  ipcMain.handle('settings:reset-usage', () => resetUsage())
  ipcMain.handle('settings:diagnostics', () => Promise.all(REQUIRED_DOMAINS.map(checkDomain)))
  ipcMain.handle('settings:codebase', (_event, root?: string) => codebaseStats(rootOf(root)))
  ipcMain.handle('settings:git', (_event, root?: string) => gitInfo(rootOf(root)))
  ipcMain.handle('settings:builtin-rules', () => builtinRules())
  ipcMain.handle('settings:project-rules', (_event, root?: string) => projectRuleFiles(rootOf(root)))
  ipcMain.handle('settings:voices', () => listVoices())
  ipcMain.handle('settings:import-vscode', () => importVscode())

  ipcMain.handle('settings:create-ignore', (_event, root?: string) => {
    const path = join(rootOf(root), IGNORE_FILE)
    try {
      if (!existsSync(path)) {
        writeFileSync(
          path,
          '# Files listed here are hidden from VOXDEV agents.\n# Use .gitignore syntax, one pattern per line.\n# *.log\n# secrets/\n',
          'utf8'
        )
      }
      clearIgnoreCache()
      return { ok: true, path }
    } catch (error) {
      return { ok: false, error: message(error) }
    }
  })

  ipcMain.handle('settings:add-model', (_event, payload: { model?: string; provider?: string }) => {
    const model = String(payload?.model ?? '').trim()
    const provider = payload?.provider
    if (provider !== 'groq' && provider !== 'google' && provider !== 'openrouter' && provider !== 'nvidia') {
      return { ok: false, error: 'Pick a provider.' }
    }
    if (!/^~?[\w.:/-]{2,120}$/.test(model)) return { ok: false, error: 'Enter a valid model ID.' }
    if (!hasProviderApiKey(provider)) return { ok: false, error: 'Add an API key for this provider first.' }
    const agents = listSavedAgents()
    if (agents.some((agent) => agent.provider === provider && agent.model === model)) {
      return { ok: false, error: 'This model is already in the list.' }
    }
    let name = (model.split('/').pop() || model).slice(0, 40)
    if (agents.some((agent) => agent.name.toLowerCase() === name.toLowerCase())) name = model.slice(0, 40)
    try {
      upsertSavedAgent({ name, provider, model })
      return { ok: true }
    } catch (error) {
      return { ok: false, error: message(error) }
    }
  })

  ipcMain.handle('settings:export', async (event, json: string) => {
    const options = { defaultPath: 'voxdev-settings.json', filters: [{ name: 'JSON', extensions: ['json'] }] }
    const win = BrowserWindow.fromWebContents(event.sender)
    const result = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options)
    if (result.canceled || !result.filePath) return { ok: false }
    try {
      writeFileSync(result.filePath, String(json), 'utf8')
      return { ok: true, path: result.filePath }
    } catch (error) {
      return { ok: false, error: message(error) }
    }
  })

  ipcMain.handle('settings:import', async (event) => {
    const path = await openDialog(event, {
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }]
    })
    if (!path) return { ok: false }
    try {
      if (statSync(path).size > 4_000_000) return { ok: false, error: 'That file is too large.' }
      return { ok: true, json: readFileSync(path, 'utf8') }
    } catch (error) {
      return { ok: false, error: message(error) }
    }
  })

  ipcMain.handle('settings:pick-sound', async (event) => {
    const path = await openDialog(event, {
      properties: ['openFile'],
      filters: [{ name: 'Audio', extensions: ['mp3', 'wav', 'ogg'] }]
    })
    if (!path) return { ok: false }
    try {
      if (statSync(path).size > 1_000_000) return { ok: false, error: 'Choose a sound under 1 MB.' }
      const ext = extname(path).slice(1).toLowerCase()
      const mime = ext === 'mp3' ? 'audio/mpeg' : `audio/${ext}`
      return {
        ok: true,
        name: basename(path),
        dataUrl: `data:${mime};base64,${readFileSync(path).toString('base64')}`
      }
    } catch (error) {
      return { ok: false, error: message(error) }
    }
  })
}
