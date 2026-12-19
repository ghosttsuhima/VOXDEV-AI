import { spawn, type ChildProcessWithoutNullStreams } from 'child_process'
import { app, BrowserWindow, ipcMain } from 'electron'
import { existsSync } from 'fs'
import { join } from 'path'
import { currentVoiceMicOwner } from '../voiceMicLock'

let child: ChildProcessWithoutNullStreams | null = null
const pausedSenders = new Set<number>()
let ready = false
let buffer = ''
let lastHeardAt = 0
let lastFocused: BrowserWindow | null = null
let restartTimer: ReturnType<typeof setTimeout> | null = null
let stopping = false
const waiters: Array<(line: string) => void> = []

function wakeDirCandidates(): string[] {
  const dirs = [
    join(process.cwd(), 'electron', 'wake'),
    join(__dirname, '../../electron/wake'),
    join(app.getAppPath(), 'electron', 'wake')
  ]
  if (process.resourcesPath) {
    dirs.push(join(process.resourcesPath, 'wake'))
  }
  return dirs
}

function scriptPath(): string | null {
  for (const dir of wakeDirCandidates()) {
    const file = join(dir, 'windowsWake.ps1')
    if (existsSync(file) && existsSync(join(dir, 'VoxWakeHost.cs')) && existsSync(join(dir, 'wake.grxml'))) {
      return file
    }
  }
  return null
}

function notifyWaiters(line: string): void {
  const pending = waiters.splice(0, waiters.length)
  for (const waiter of pending) waiter(line)
}

function waitForLine(prefix: string, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      const index = waiters.indexOf(onLine)
      if (index >= 0) waiters.splice(index, 1)
      resolve(false)
    }, timeoutMs)
    const onLine = (line: string): void => {
      if (!line.startsWith(prefix)) {
        waiters.push(onLine)
        return
      }
      clearTimeout(timer)
      resolve(true)
    }
    waiters.push(onLine)
  })
}

function activeWindow(): BrowserWindow | null {
  const focused = BrowserWindow.getFocusedWindow()
  if (focused && !focused.isDestroyed()) return focused
  if (lastFocused && !lastFocused.isDestroyed()) return lastFocused
  return BrowserWindow.getAllWindows().find((win) => !win.isDestroyed()) ?? null
}

function broadcast(phrase: string): void {
  if (pausedSenders.size > 0) return
  const now = Date.now()
  if (now - lastHeardAt < 700) return
  lastHeardAt = now
  const target = activeWindow()
  if (!target) return
  const ownerId = currentVoiceMicOwner()
  if (ownerId != null && ownerId !== target.webContents.id) return
  target.webContents.send('wake:heard', { phrase })
}

function onLine(line: string): void {
  notifyWaiters(line)
  if (line.startsWith('READY')) {
    ready = true
    return
  }
  if (line.startsWith('ERROR\t') || line.startsWith('ERROR')) {
    console.error(`Wake listener: ${line}`)
    return
  }
  if (line.startsWith('REJECT\t') || line.startsWith('PAUSED') || line.startsWith('RESUMED')) {
    return
  }
  if (!line.startsWith('WAKE\t')) return
  const phrase = line.slice(5).split('\t')[0]?.trim().toLowerCase() ?? ''
  if (!phrase) return
  console.log(`Wake heard: ${phrase}`)
  broadcast(phrase)
}

function trackFocus(): void {
  app.on('browser-window-focus', (_event, win) => {
    lastFocused = win
  })
}

export function windowsWakeReady(): boolean {
  return ready
}

export function startWindowsWake(): void {
  if (process.platform !== 'win32' || child || stopping) return
  const script = scriptPath()
  if (!script) {
    console.error('Wake listener: script not found')
    return
  }
  const proc = spawn(
    'powershell.exe',
    ['-NoProfile', '-STA', '-File', script],
    { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }
  )
  child = proc
  proc.stdout.setEncoding('utf8')
  proc.stdout.on('data', (chunk: string) => {
    buffer += chunk
    const lines = buffer.split(/\r?\n/)
    buffer = lines.pop() ?? ''
    for (const line of lines) onLine(line.trim())
  })
  proc.stderr.setEncoding('utf8')
  proc.stderr.on('data', (chunk: string) => {
    const text = chunk.trim()
    if (text) console.error(`Wake listener: ${text}`)
  })
  proc.on('exit', () => {
    child = null
    ready = false
    buffer = ''
    if (stopping) return
    if (restartTimer) clearTimeout(restartTimer)
    restartTimer = setTimeout(() => {
      restartTimer = null
      startWindowsWake()
    }, 800)
  })
}

export async function pauseWindowsWake(senderId?: number): Promise<void> {
  const id = senderId ?? 0
  const wasIdle = pausedSenders.size === 0
  pausedSenders.add(id)
  if (wasIdle && child && ready) {
    const paused = waitForLine('PAUSED', 1200)
    child.stdin.write('PAUSE\n')
    await paused
  }
}

export async function resumeWindowsWake(senderId?: number): Promise<void> {
  const id = senderId ?? 0
  pausedSenders.delete(id)
  if (pausedSenders.size === 0 && child && ready) {
    const resumed = waitForLine('RESUMED', 1200)
    child.stdin.write('RESUME\n')
    await resumed
  }
}

export function releaseWindowsWakeSender(senderId: number): void {
  pausedSenders.delete(senderId)
  if (pausedSenders.size === 0 && child && ready) {
    child.stdin.write('RESUME\n')
  }
}

export function registerWindowsWakeIpc(): void {
  trackFocus()
  ipcMain.handle('wake:status', async () => {
    if (!ready) {
      const started = Date.now()
      while (!ready && Date.now() - started < 8000) {
        await new Promise((resolve) => setTimeout(resolve, 80))
      }
    }
    return { ok: ready, engine: ready ? 'windows' : 'none' }
  })
  ipcMain.handle('wake:pause', async (event) => {
    await pauseWindowsWake(event.sender.id)
    return { ok: true }
  })
  ipcMain.handle('wake:resume', async (event) => {
    await resumeWindowsWake(event.sender.id)
    return { ok: true }
  })
  app.on('web-contents-created', (_event, contents) => {
    const id = contents.id
    contents.once('destroyed', () => {
      releaseWindowsWakeSender(id)
    })
  })
}

export function stopWindowsWake(): void {
  stopping = true
  if (restartTimer) {
    clearTimeout(restartTimer)
    restartTimer = null
  }
  if (!child) return
  try {
    child.stdin.write('QUIT\n')
  } catch {
    /* already closed */
  }
  const proc = child
  child = null
  ready = false
  setTimeout(() => {
    if (!proc.killed) proc.kill()
  }, 400)
}
