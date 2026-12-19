import { app, shell, BrowserWindow, ipcMain, Menu, session } from 'electron'
import { join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import icon from '../resources/icon.png?asset'
import { registerFsIpc } from './fsIpc'
import { registerTerminalIpc } from './terminalHost'
import { registerAiSettingsIpc } from './ai-settings/ipc'
import { ensureElevenLabsVoiceDefaults, getElevenLabsTtsKey } from './ai-settings/store'
import { registerAiIpc } from './ai/ipc'
import { registerVoiceMicIpc } from './voiceMicLock'

import {
  attachCodeServerLifecycle,
  startCodeServerForFolder,
  stopCodeServer,
  type EnsureProgress
} from './codeServerHost'
import { VOXDEV_DEBRAND_CSS } from './voxdevBranding'
import { installFrameAllowPolicy } from './framePolicy'
import { installWorkbenchGuestHooks } from './workbenchGuest'

function createWindow(search = ''): BrowserWindow {
  const mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 720,
    minHeight: 480,
    show: false,
    frame: false,
    autoHideMenuBar: true,
    backgroundColor: '#0a0a0c',
    title: 'VOXDEV AI',
    ...(process.platform === 'linux' ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/preload.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
      // Needed so IdeWindowPage can host the debranded workbench engine in-page.
      webviewTag: true
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    if (details.url.startsWith('http://127.0.0.1') || details.url.startsWith('http://localhost')) {
      return { action: 'allow' }
    }
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    const url = new URL(process.env['ELECTRON_RENDERER_URL'])
    if (search) {
      const params = new URLSearchParams(search.replace(/^\?/, ''))
      params.forEach((value, key) => {
        url.searchParams.set(key, value)
      })
    }
    mainWindow.loadURL(url.toString())
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'), {
      search: search.replace(/^\?/, '')
    })
  }

  return mainWindow
}

function createIdeWindow(payload: { folderName: string; folderPath: string }): BrowserWindow {
  const search = `view=ide&folder=${encodeURIComponent(payload.folderName)}&path=${encodeURIComponent(payload.folderPath)}`
  const win = createWindow(search)
  attachCodeServerLifecycle(win)
  win.setTitle(`${payload.folderName || 'Folder'} — VOXDEV AI`)
  return win
}

let homeWindow: BrowserWindow | null = null

function isHomeUrl(url: string): boolean {
  if (!url) return false
  try {
    return new URL(url).searchParams.get('view') !== 'ide'
  } catch {
    return !url.includes('view=ide')
  }
}

function focusWindow(win: BrowserWindow): void {
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

function findHomeWindow(): BrowserWindow | null {
  if (homeWindow && !homeWindow.isDestroyed()) return homeWindow
  for (const win of BrowserWindow.getAllWindows()) {
    if (win.isDestroyed()) continue
    if (isHomeUrl(win.webContents.getURL())) {
      homeWindow = win
      return win
    }
  }
  return null
}

function trackHomeWindow(win: BrowserWindow): BrowserWindow {
  homeWindow = win
  win.on('closed', () => {
    if (homeWindow === win) homeWindow = null
  })
  return win
}

function openHomeWindow(): BrowserWindow {
  const existing = findHomeWindow()
  if (existing) {
    focusWindow(existing)
    return existing
  }
  return trackHomeWindow(createWindow())
}

app.whenReady().then(() => {
  electronApp.setAppUserModelId('com.voxdev.ai')
  // Drop Electron's default Edit menu (Copy/Paste accelerators steal Ctrl+C/V
  // from the integrated terminal — VOXDEV uses IdeMenuBar instead).
  Menu.setApplicationMenu(null)
  // Must run before any window loads so code-server iframes are not CSP-blocked.
  installFrameAllowPolicy()
  // Allow mic for voice assistant (Web Speech / getUserMedia) in the shell.
  const sess = session.defaultSession
  sess.setPermissionRequestHandler((_webContents, permission, callback) => {
    const allowed = permission === 'media' || String(permission) === 'microphone'
    callback(allowed)
  })
  sess.setPermissionCheckHandler((_webContents, permission) => {
    return permission === 'media' || String(permission) === 'microphone'
  })
  // Scrub Copilot/chat welcome inside the workbench iframe and open a real file.
  installWorkbenchGuestHooks()

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  ipcMain.on('ping', () => console.log('pong'))

  registerFsIpc()
  registerTerminalIpc()
  registerAiSettingsIpc()
  registerAiIpc()
  // Import a previously saved ElevenLabs key into encrypted settings when this worktree has no .env.
  getElevenLabsTtsKey()
  // Persist ElevenLabs as the speaking voice so a restart cannot restore HeyGen or another default.
  ensureElevenLabsVoiceDefaults()
  registerVoiceMicIpc()

  ipcMain.handle('app:get-version', () => {
    return app.getVersion()
  })

  ipcMain.handle('auth:login', async (_event, credentials: { email: string }) => ({
    success: true,
    user: {
      id: 'dev_user_01',
      name: credentials.email.split('@')[0],
      email: credentials.email
    }
  }))

  ipcMain.handle('auth:oauth', async (_event, provider: string) => ({
    success: true,
    user: {
      id: `${provider}_dev_01`,
      name: `VOXDEV ${provider} User`,
      email: `user@${provider}.local`
    }
  }))

  ipcMain.handle('auth:offline', async () => undefined)

  const controlWindow = (event: Electron.IpcMainEvent): BrowserWindow | null =>
    BrowserWindow.fromWebContents(event.sender)

  ipcMain.on('window:minimize', (event) => {
    controlWindow(event)?.minimize()
  })
  ipcMain.on('window:toggle-maximize', (event) => {
    const win = controlWindow(event)
    if (!win) return
    if (win.isMaximized()) win.unmaximize()
    else win.maximize()
  })
  ipcMain.on('window:close', (event) => {
    controlWindow(event)?.close()
  })

  // Primary IDE path: VOXDEV IdeWindowPage chrome + embedded workbench engine.
  ipcMain.handle('window:open-home', () => {
    openHomeWindow()
    return { success: true }
  })

  ipcMain.handle(
    'window:open-ide',
    (_event, payload: { folderName: string; folderPath: string }) => {
      createIdeWindow(payload)
      return { success: true, mode: 'voxdev-shell' as const }
    }
  )

  ipcMain.handle(
    'window:open-classic-ide',
    (_event, payload: { folderName: string; folderPath: string }) => {
      createIdeWindow(payload)
      return { success: true, mode: 'classic' as const }
    }
  )

  ipcMain.handle(
    'workbench:start',
    async (
      event,
      payload: { folderPath: string; openFilePath?: string | null }
    ): Promise<{ url: string; port: number } | { error: string }> => {
      const win = BrowserWindow.fromWebContents(event.sender)
      if (!win) return { error: 'No window' }
      try {
        const { existsSync, mkdirSync } = await import('fs')
        const target = payload.folderPath || process.cwd()
        if (!existsSync(target)) {
          mkdirSync(target, { recursive: true })
        }
        const result = await startCodeServerForFolder(
          target,
          win.id,
          (_progress: EnsureProgress) => {
            /* renderer shows its own status */
          },
          payload.openFilePath
        )
        return { url: result.url, port: result.port }
      } catch (error) {
        return { error: error instanceof Error ? error.message : String(error) }
      }
    }
  )

  ipcMain.handle('workbench:debrand-css', () => VOXDEV_DEBRAND_CSS)

  // Dev/proof: native window bitmap (includes compositing — not just host DOM).
  ipcMain.handle('window:capture-page', async (event): Promise<{ pngBase64: string } | { error: string }> => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return { error: 'No window' }
    try {
      const image = await win.capturePage()
      return { pngBase64: image.toPNG().toString('base64') }
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) }
    }
  })

  trackHomeWindow(createWindow())

  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) trackHomeWindow(createWindow())
  })
})

app.on('before-quit', () => {
  void stopCodeServer()
})

app.on('window-all-closed', () => {
  void stopCodeServer()
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
