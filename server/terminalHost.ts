import { app, BrowserWindow, ipcMain } from 'electron'
import { spawn, type ChildProcessWithoutNullStreams } from 'child_process'
import { existsSync } from 'fs'
import { randomUUID } from 'crypto'

interface PtyHandle {
  write: (data: string) => void
  resize: (cols: number, rows: number) => void
  kill: () => void
}

interface TermSession {
  id: string
  ownerId: number
  handle: PtyHandle
}

const sessions = new Map<string, TermSession>()

function resolveCwd(cwd?: string): string {
  if (cwd && existsSync(cwd)) return cwd
  return process.cwd()
}

function defaultShell(): { file: string; args: string[] } {
  if (process.platform === 'win32') {
    return { file: 'powershell.exe', args: ['-NoLogo'] }
  }
  const shell = process.env.SHELL || '/bin/bash'
  return { file: shell, args: [] }
}

function wrapNodePty(
  cwd: string,
  cols: number,
  rows: number,
  onData: (d: string) => void,
  onExit: (c: number) => void
): PtyHandle {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const pty = require('node-pty') as typeof import('node-pty')
  const { file, args } = defaultShell()
  const term = pty.spawn(file, args, {
    name: 'xterm-256color',
    cols,
    rows,
    cwd,
    env: process.env as Record<string, string>,
    // ConPTY delivers Ctrl+C (ETX) as a real console interrupt on Windows.
    ...(process.platform === 'win32' ? { useConpty: true } : {})
  })
  term.onData(onData)
  term.onExit(({ exitCode }) => onExit(exitCode ?? 0))
  return {
    write: (data) => term.write(data),
    resize: (nextCols, nextRows) => term.resize(nextCols, nextRows),
    kill: () => {
      try {
        term.kill()
      } catch {
        /* already closed */
      }
    }
  }
}

function wrapPipeShell(
  cwd: string,
  onData: (d: string) => void,
  onExit: (c: number) => void
): PtyHandle {
  const { file, args } = defaultShell()
  const child: ChildProcessWithoutNullStreams = spawn(file, args, {
    cwd,
    env: process.env,
    windowsHide: true
  })

  child.stdout.on('data', (chunk: Buffer) => onData(chunk.toString('utf8')))
  child.stderr.on('data', (chunk: Buffer) => onData(chunk.toString('utf8')))
  child.on('exit', (code) => onExit(code ?? 0))
  child.on('error', (error) => {
    onData(`\r\n[terminal error] ${error.message}\r\n`)
    onExit(1)
  })

  onData(
    '\r\n[VOXDEV] Using pipe shell fallback (node-pty unavailable for this Electron ABI).\r\n'
  )

  return {
    write: (data) => {
      child.stdin.write(data)
    },
    resize: () => {
      /* pipes have no TTY size */
    },
    kill: () => {
      child.kill()
    }
  }
}

function sendToOwner(ownerId: number, channel: string, payload: unknown): void {
  const win = BrowserWindow.fromId(ownerId)
  win?.webContents.send(channel, payload)
}

export function registerTerminalIpc(): void {
  ipcMain.handle(
    'terminal:create',
    (
      event,
      payload: { cwd?: string; cols?: number; rows?: number }
    ): { id: string; backend: 'node-pty' | 'pipe' } => {
      const id = randomUUID()
      const ownerId = BrowserWindow.fromWebContents(event.sender)?.id
      if (ownerId == null) {
        throw new Error('No browser window for terminal')
      }

      const cwd = resolveCwd(payload.cwd)
      const cols = payload.cols ?? 80
      const rows = payload.rows ?? 24

      const onData = (data: string): void => {
        sendToOwner(ownerId, 'terminal:data', { id, data })
      }
      const onExit = (exitCode: number): void => {
        sendToOwner(ownerId, 'terminal:exit', { id, exitCode })
        sessions.delete(id)
      }

      let handle: PtyHandle
      let backend: 'node-pty' | 'pipe' = 'node-pty'
      try {
        handle = wrapNodePty(cwd, cols, rows, onData, onExit)
      } catch (error) {
        console.warn('[terminal] node-pty failed, using pipe fallback:', error)
        backend = 'pipe'
        handle = wrapPipeShell(cwd, onData, onExit)
      }

      sessions.set(id, { id, ownerId, handle })
      return { id, backend }
    }
  )

  ipcMain.on('terminal:write', (_event, payload: { id: string; data: string }) => {
    sessions.get(payload.id)?.handle.write(payload.data)
  })

  ipcMain.on('terminal:resize', (_event, payload: { id: string; cols: number; rows: number }) => {
    sessions.get(payload.id)?.handle.resize(payload.cols, payload.rows)
  })

  ipcMain.on('terminal:kill', (_event, payload: { id: string }) => {
    const session = sessions.get(payload.id)
    if (!session) return
    session.handle.kill()
    sessions.delete(payload.id)
  })

  app.on('browser-window-created', (_event, win) => {
    win.on('closed', () => {
      for (const [id, session] of sessions) {
        if (session.ownerId === win.id) {
          session.handle.kill()
          sessions.delete(id)
        }
      }
    })
  })
}
