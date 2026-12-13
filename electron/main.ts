import { app, shell, BrowserWindow, ipcMain } from 'electron'
import { join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import icon from '../resources/icon.png?asset'
import { registerFsIpc } from './fsIpc'
import { registerTerminalIpc } from './terminalHost'
import {
  attachCodeServerLifecycle,
  startCodeServerForFolder,
  stopCodeServer,
  type EnsureProgress
} from './codeServerHost'
import { ideBootstrapHtml } from './ideBootstrap'

function createWindow(search = ''): BrowserWindow {
  const mainWindow = new BrowserWindow({
    width: 1024,
    height: 640,
    minWidth: 480,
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
      nodeIntegration: false
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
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

function sendBootstrapProgress(win: BrowserWindow, progress: EnsureProgress | { phase: 'starting' }): void {
  win.webContents
    .executeJavaScript(
      `window.voxIdeBootstrap && window.voxIdeBootstrap.onProgress(${JSON.stringify(progress)})`
    )
    .catch(() => {
      /* page may not be ready */
    })
}

function sendBootstrapError(win: BrowserWindow, message: string): void {
  win.webContents
    .executeJavaScript(
      `window.voxIdeBootstrap && window.voxIdeBootstrap.onError(${JSON.stringify(message)})`
    )
    .catch(() => {
      /* ignore */
    })
}

async function bootCodeServerInWindow(
  win: BrowserWindow,
  payload: { folderName: string; folderPath: string }
): Promise<void> {
  const folderPath = payload.folderPath || process.cwd()
  try {
    sendBootstrapProgress(win, { phase: 'checking' })
    const { url } = await startCodeServerForFolder(folderPath, win.id, (progress) => {
      sendBootstrapProgress(win, progress)
    })
    sendBootstrapProgress(win, { phase: 'starting' })
    sendBootstrapProgress(win, { phase: 'ready', percent: 100 })
    await win.loadURL(url)
    win.setTitle(`${payload.folderName || 'Folder'} — VOXDEV AI (VS Code)`)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    sendBootstrapError(win, message)
  }
}

function createIdeWorkbenchWindow(payload: {
  folderName: string
  folderPath: string
}): BrowserWindow {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 720,
    minHeight: 480,
    show: false,
    // Native frame so the full VS Code workbench has standard window controls.
    frame: true,
    autoHideMenuBar: true,
    backgroundColor: '#1e1e1e',
    title: `${payload.folderName || 'Folder'} — VOXDEV AI`,
    ...(process.platform === 'linux' ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/preload.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  attachCodeServerLifecycle(win)

  win.on('ready-to-show', () => {
    win.show()
  })

  win.webContents.setWindowOpenHandler((details) => {
    // Keep VS Code extension / docs links inside or open external http(s).
    if (details.url.startsWith('http://127.0.0.1') || details.url.startsWith('http://localhost')) {
      return { action: 'allow' }
    }
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  const html = ideBootstrapHtml(payload.folderName || 'Folder', payload.folderPath || '')
  void win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`).then(() => {
    void bootCodeServerInWindow(win, payload)
  })

  return win
}

function createClassicIdeWindow(payload: {
  folderName: string
  folderPath: string
}): BrowserWindow {
  const search = `view=ide&folder=${encodeURIComponent(payload.folderName)}&path=${encodeURIComponent(payload.folderPath)}`
  return createWindow(search)
}

app.whenReady().then(() => {
  electronApp.setAppUserModelId('com.voxdev.ai')

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  ipcMain.on('ping', () => console.log('pong'))

  registerFsIpc()
  registerTerminalIpc()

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

  ipcMain.handle(
    'window:open-ide',
    (_event, payload: { folderName: string; folderPath: string }) => {
      createIdeWorkbenchWindow(payload)
      return { success: true, mode: 'code-server' as const }
    }
  )

  ipcMain.handle(
    'window:open-classic-ide',
    (_event, payload: { folderName: string; folderPath: string }) => {
      createClassicIdeWindow(payload)
      return { success: true, mode: 'classic' as const }
    }
  )

  ipcMain.handle(
    'window:retry-code-server',
    async (event, payload: { folderName: string; folderPath: string }) => {
      const win = BrowserWindow.fromWebContents(event.sender)
      if (!win) return { success: false }
      await bootCodeServerInWindow(win, payload)
      return { success: true }
    }
  )

  createWindow()

  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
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
