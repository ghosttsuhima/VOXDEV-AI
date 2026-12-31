import { spawn, type ChildProcessWithoutNullStreams } from 'child_process'
import { BrowserWindow, ipcMain } from 'electron'
import { existsSync, readFileSync } from 'fs'
import { join } from 'path'

let child: ChildProcessWithoutNullStreams | null = null
let pauseCount = 0
const pauseOwners = new Set<number>()
let ready = false
let buffer = ''
let lastHeardAt = 0
let hostPaused = false
const pauseWaiters: Array<() => void> = []
const resumeWaiters: Array<() => void> = []

function waitForHost(waiters: Array<() => void>, already: boolean, timeoutMs: number): Promise<void> {
  if (already) return Promise.resolve()
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      const index = waiters.indexOf(done)
      if (index >= 0) waiters.splice(index, 1)
      resolve()
    }, timeoutMs)
    const done = (): void => {
      clearTimeout(timer)
      resolve()
    }
    waiters.push(done)
  })
}

function writeWakeCommand(command: string): void {
  if (!child || !ready) return
  try {
    child.stdin.write(`${command}\n`)
  } catch (error) {
    console.error(`Wake listener: ${error instanceof Error ? error.message : String(error)}`)
  }
}

function scriptPath(): string | null {
  const candidates = [
    join(process.cwd(), 'server', 'wake', 'windowsWake.ps1'),
    join(__dirname, '../../server/wake/windowsWake.ps1')
  ]
  return candidates.find((file) => existsSync(file)) ?? null
}

function broadcastStop(phrase: string): void {
  const focused = BrowserWindow.getFocusedWindow()
  const target =
    focused && !focused.isDestroyed()
      ? focused
      : BrowserWindow.getAllWindows().find((win) => !win.isDestroyed())
  target?.webContents.send('stop:heard', { phrase })
}

function isStopKeyword(phrase: string): boolean {
  const normalized = phrase.toLowerCase().replace(/[^a-z]+/g, ' ').trim()
  return (
    normalized === 'stop' ||
    normalized === 'stop it' ||
    normalized === 'stop now' ||
    normalized === 'stop please' ||
    normalized === 'please stop' ||
    normalized === 'stop voxdev' ||
    normalized === 'stop vox dev' ||
    normalized === 'voxdev stop' ||
    normalized === 'vox dev stop'
  )
}

function wakeTargetWindow(): BrowserWindow | null {
  const focused = BrowserWindow.getFocusedWindow()
  if (focused && !focused.isDestroyed()) return focused
  return BrowserWindow.getAllWindows().find((win) => !win.isDestroyed()) ?? null
}

function broadcastCandidate(phrase: string, wav: Buffer): void {
  if (pauseCount > 0) return
  const payload = {
    phrase,
    wavBase64: wav.toString('base64')
  }
  wakeTargetWindow()?.webContents.send('wake:candidate', payload)
}

/** Command mic starts only after English "voxdev" is confirmed by the wake model. */
function isWakeKeyword(phrase: string): boolean {
  const normalized = phrase.toLowerCase().replace(/[^a-z]+/g, ' ').trim()
  if (!normalized || normalized.includes('hey')) return false
  return normalized === 'voxdev' || normalized === 'vox dev'
}

function onLine(line: string): void {
  if (line.startsWith('READY')) {
    ready = true
    hostPaused = false
    console.log('Wake listener ready')
    return
  }
  if (line === 'PAUSED') {
    hostPaused = true
    console.log('Wake paused')
    pauseWaiters.splice(0).forEach((done) => done())
    return
  }
  if (line === 'RESUMED' || line === 'WAKEMODE' || line === 'STOPMODE') {
    if (line === 'RESUMED' || line === 'STOPMODE') hostPaused = false
    if (line === 'RESUMED') {
      console.log('Wake resumed')
      resumeWaiters.splice(0).forEach((done) => done())
    }
    return
  }
  if (line.startsWith('ERROR\t') || line.startsWith('ERROR')) {
    console.error(`Wake listener: ${line}`)
    return
  }
  if (line.startsWith('HEARD\t')) {
    if (pauseCount > 0) return
    console.log(`Wake raw: ${line.slice(6)}`)
    return
  }
  if (line.startsWith('STOP\t')) {
    if (pauseCount > 0) return
    const parts = line.slice(5).split('\t')
    const phrase = (parts[0] ?? '').trim().toLowerCase()
    const confidence = Number.parseFloat(parts[1] ?? '0')
    if (!phrase || !isStopKeyword(phrase)) return
    if (!Number.isFinite(confidence) || confidence < 0.88) return
    console.log(`Stop heard: ${phrase} (${confidence.toFixed(2)})`)
    broadcastStop(phrase)
    return
  }
  if (line.startsWith('REJECT\t')) {
    const parts = line.slice(7).split('\t')
    const phrase = (parts[0] ?? '').trim()
    const confidence = parts[1] ?? ''
    if (phrase) console.log(`Wake rejected: ${phrase} (${confidence})`)
    return
  }
  if (pauseCount > 0) return
  if (!line.startsWith('WAKE\t')) return
  const parts = line.slice(5).split('\t')
  const phrase = (parts[0] ?? line.slice(5)).trim().toLowerCase()
  const confidence = parts.length > 1 ? Number.parseFloat(parts[1] ?? '0') : 1
  const wavPath = (parts[2] ?? '').trim()
  if (!phrase || !isWakeKeyword(phrase)) return
  if (!Number.isFinite(confidence) || confidence < 0.9) return
  if (!wavPath || !existsSync(wavPath)) {
    console.log(`Wake rejected: ${phrase} (no audio)`)
    return
  }
  const now = Date.now()
  if (now - lastHeardAt < 280) return
  try {
    const wav = readFileSync(wavPath)
    if (wav.length < 800) {
      console.log(`Wake rejected: ${phrase} (short audio)`)
      return
    }
    console.log(`Wake candidate: ${phrase} (${confidence.toFixed(2)})`)
    broadcastCandidate(phrase, wav)
  } catch (error) {
    console.log(`Wake rejected: ${phrase} (${error instanceof Error ? error.message : String(error)})`)
  }
}

export function windowsWakeReady(): boolean {
  return ready
}

export function startWindowsWake(): void {
  if (process.platform !== 'win32' || child) return
  const script = scriptPath()
  if (!script) return
  const proc = spawn(
    'powershell.exe',
    ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', script],
    { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }
  )
  child = proc
  proc.stdout.setEncoding('utf8')
  proc.stdout.on('data', (chunk: string) => {
    if (child !== proc) return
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
    if (child !== proc) return
    child = null
    ready = false
    hostPaused = false
    pauseCount = 0
    pauseOwners.clear()
    buffer = ''
  })
}

export async function pauseWindowsWake(ownerId?: number): Promise<void> {
  if (typeof ownerId === 'number') pauseOwners.add(ownerId)
  pauseCount = pauseOwners.size || pauseCount + 1
  if (hostPaused) return
  writeWakeCommand('PAUSE')
  await waitForHost(pauseWaiters, hostPaused, 900)
}

export async function resumeWindowsWake(ownerId?: number): Promise<void> {
  if (typeof ownerId === 'number') pauseOwners.delete(ownerId)
  else pauseOwners.clear()
  pauseCount = pauseOwners.size
  if (pauseCount > 0) return
  writeWakeCommand('WAKEMODE')
  writeWakeCommand('RESUME')
  await waitForHost(resumeWaiters, !hostPaused, 900)
}

export function listenWindowsStop(): void {
  pauseOwners.clear()
  pauseCount = 0
  hostPaused = false
  writeWakeCommand('STOPMODE')
}

export function registerWindowsWakeIpc(): void {
  ipcMain.handle('wake:status', () => ({ ok: ready, engine: ready ? 'windows' : 'none' }))
  ipcMain.handle('wake:pause', async (event) => {
    await pauseWindowsWake(event.sender.id)
    return { ok: true }
  })
  ipcMain.handle('wake:resume', async (event) => {
    await resumeWindowsWake(event.sender.id)
    return { ok: true }
  })
  ipcMain.handle('wake:stop-listen', () => {
    listenWindowsStop()
    return { ok: true }
  })
  ipcMain.handle('wake:wake-listen', async (event) => {
    await resumeWindowsWake(event.sender.id)
    return { ok: true }
  })
  ipcMain.on(
    'wake:confirm-log',
    (
      _event,
      payload: { phrase?: string; ok?: boolean; score?: number; ms?: number; error?: string }
    ) => {
      const phrase = (payload?.phrase ?? 'voxdev').trim() || 'voxdev'
      const score = Number.isFinite(payload?.score) ? Number(payload.score).toFixed(2) : '0.00'
      const ms = Number.isFinite(payload?.ms) ? ` ${Math.round(Number(payload.ms))}ms` : ''
      if (payload?.ok) {
        lastHeardAt = Date.now()
        console.log(`Wake heard: ${phrase} (model ${score}${ms})`)
      }
      else if (payload?.error) console.log(`Wake rejected: ${phrase} (model ${score}${ms}; ${payload.error})`)
      else console.log(`Wake rejected: ${phrase} (model ${score}${ms})`)
    }
  )
}

export function stopWindowsWake(): void {
  if (!child) return
  try {
    child.stdin.write('QUIT\n')
  } catch {
    /* already closed */
  }
  const proc = child
  child = null
  ready = false
  hostPaused = false
  buffer = ''
  setTimeout(() => {
    if (!proc.killed) proc.kill()
  }, 400)
}
