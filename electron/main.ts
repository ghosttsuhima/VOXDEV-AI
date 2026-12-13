import { app, shell, BrowserWindow, ipcMain } from 'electron'
import { join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import icon from '../resources/icon.png?asset'
import { registerFsIpc } from './fsIpc'
import { registerTerminalIpc } from './terminalHost'

function createWindow(search = ''): BrowserWindow {
  // Create the browser window.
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

  // HMR for renderer base on electron-vite cli.
  // Load the remote URL for development or the local html file for production.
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

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.whenReady().then(() => {
  // Set app user model id for windows
  electronApp.setAppUserModelId('com.voxdev.ai')

  // Default open or close DevTools by F12 in development
  // and ignore CommandOrControl + R in production.
  // see https://github.com/alex8088/electron-toolkit/tree/master/packages/utils
  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  // IPC test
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
      const search = `view=ide&folder=${encodeURIComponent(payload.folderName)}&path=${encodeURIComponent(payload.folderPath)}`
      createWindow(search)
      return { success: true }
    }
  )

  createWindow()

  app.on('activate', function () {
    // On macOS it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
