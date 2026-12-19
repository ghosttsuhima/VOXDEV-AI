import { app, BrowserWindow, ipcMain, type WebContents } from 'electron'

export type VoiceMicRole = 'home' | 'ide'

export type VoiceMicState = {
  ownerId: number | null
  role: VoiceMicRole | null
}

let ownerId: number | null = null
let ownerRole: VoiceMicRole | null = null

function snapshot(): VoiceMicState {
  return { ownerId, role: ownerRole }
}

export function currentVoiceMicOwner(): number | null {
  return ownerId
}

function broadcast(): void {
  const state = snapshot()
  for (const win of BrowserWindow.getAllWindows()) {
    if (win.isDestroyed()) continue
    win.webContents.send('voice:mic-changed', state)
  }
}

function releaseIfOwner(contentsId: number): void {
  if (ownerId !== contentsId) return
  ownerId = null
  ownerRole = null
  broadcast()
}

function watchContents(contents: WebContents): void {
  const id = contents.id
  contents.once('destroyed', () => {
    releaseIfOwner(id)
  })
}

export function registerVoiceMicIpc(): void {
  ipcMain.handle('voice:mic-id', (event): number => event.sender.id)
  ipcMain.handle('voice:mic-state', (): VoiceMicState => snapshot())

  ipcMain.handle(
    'voice:claim-mic',
    (event, payload?: { role?: VoiceMicRole; steal?: boolean }): VoiceMicState & { ok: boolean } => {
      const id = event.sender.id
      const role: VoiceMicRole = payload?.role === 'ide' ? 'ide' : 'home'
      const steal = payload?.steal !== false
      if (ownerId != null && ownerId !== id && !steal) {
        return { ok: false, ...snapshot() }
      }
      ownerId = id
      ownerRole = role
      broadcast()
      return { ok: true, ...snapshot() }
    }
  )

  ipcMain.handle('voice:release-mic', (event): VoiceMicState => {
    releaseIfOwner(event.sender.id)
    return snapshot()
  })

  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) watchContents(win.webContents)
  }

  app.on('browser-window-created', (_event, win) => {
    watchContents(win.webContents)
  })
}
