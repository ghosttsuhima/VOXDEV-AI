import { app, shell, BrowserWindow, ipcMain, Menu, session } from 'electron'
import { join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import icon from '../resources/icon.png?asset'
import { registerFsIpc } from './fsIpc'
import { registerTerminalIpc } from './terminalHost'
import { registerAiSettingsIpc } from './ai-settings/ipc'
import { registerAiIpc } from './ai/ipc'
import { registerWindowsWakeIpc, stopWindowsWake } from './wake/windowsWake'
import { registerAppSettingsIpc, trayKeepsAppAlive } from './appSettings/ipc'
import {
  getPrefs,
  readSessionWindows,
  saveSessionWindows,
  type RestorableWindow
} from './appSettings/store'
import { loadedRuleNames } from './ai/loadRules'

import {
  attachCodeServerLifecycle,
  startCodeServerForFolder,
  stopCodeServer,
  type EnsureProgress
} from './codeServerHost'
import { VOXDEV_DEBRAND_CSS } from './voxdevBranding'
import { installFrameAllowPolicy } from './framePolicy'
import { installWorkbenchGuestHooks } from './workbenchGuest'

function windowPreferences(): Electron.BrowserWindowConstructorOptions['webPreferences'] {
  return {
    preload: join(__dirname, '../preload/preload.js'),
    sandbox: false,
    contextIsolation: true,
    nodeIntegration: false,
    // Needed so IdeWindowPage can host the debranded workbench engine in-page.
    webviewTag: true
  }
}

function idePayloadFromUrl(raw: string): { folderName: string; folderPath: string } | null {
  try {
    const url = new URL(raw)
    if (url.searchParams.get('view') !== 'ide') return null
    return {
      folderName: url.searchParams.get('folder') || '',
      folderPath: url.searchParams.get('path') || ''
    }
  } catch {
    return null
  }
}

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
    webPreferences: windowPreferences()
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    const ide = idePayloadFromUrl(details.url)
    if (ide) {
      createIdeWindow(ide)
      return { action: 'deny' }
    }
    if (details.url.startsWith('http://127.0.0.1') || details.url.startsWith('http://localhost')) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          webPreferences: windowPreferences()
        }
      }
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

  mainWindow.webContents.setBackgroundThrottling(false)
  mainWindow.on('close', () => {
    console.log('VOXDEV window close')
  })
  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    console.log(`VOXDEV renderer gone: ${details.reason} (${details.exitCode})`)
  })

  return mainWindow
}

const openIdeWindows = new Map<number, RestorableWindow>()
let quitting = false

function rememberWindows(): void {
  saveSessionWindows([...openIdeWindows.values()])
}

function createIdeWindow(payload: { folderName: string; folderPath: string }): BrowserWindow {
  const search = `view=ide&folder=${encodeURIComponent(payload.folderName)}&path=${encodeURIComponent(payload.folderPath)}`
  const win = createWindow(search)
  const id = win.id
  openIdeWindows.set(id, { folderName: payload.folderName, folderPath: payload.folderPath })
  rememberWindows()
  win.on('closed', () => {
    openIdeWindows.delete(id)
    // Keep the list when this was the last window, so it can come back on launch.
    if (!quitting && BrowserWindow.getAllWindows().length > 0) rememberWindows()
  })
  attachCodeServerLifecycle(win)
  win.setTitle(`${payload.folderName || 'Folder'} — VOXDEV AI`)
  return win
}

app.whenReady().then(() => {
  electronApp.setAppUserModelId('com.voxdev.ai')
  console.log(`AI rules loaded: ${loadedRuleNames().join(', ')}`)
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
  registerWindowsWakeIpc()
  registerAppSettingsIpc(() => createWindow())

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

  const restore = getPrefs().windowRestoration === 'last' ? readSessionWindows() : []
  createWindow()
  saveSessionWindows([])
  for (const payload of restore) createIdeWindow(payload)

  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('before-quit', () => {
  console.log('VOXDEV before-quit')
  quitting = true
  stopWindowsWake()
  void stopCodeServer()
})

app.on('window-all-closed', () => {
  console.log('VOXDEV window-all-closed')
  void stopCodeServer()
  if (process.platform !== 'darwin' && !trayKeepsAppAlive()) {
    app.quit()
  }
})
