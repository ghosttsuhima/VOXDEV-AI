// electron/preload.ts
import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'

// Window controls for the frameless titlebar
const api = {
  minimizeWindow: (): void => ipcRenderer.send('window:minimize'),
  toggleMaximizeWindow: (): void => ipcRenderer.send('window:toggle-maximize'),
  closeWindow: (): void => ipcRenderer.send('window:close')
}

const voxdevAPI = {
  getAppVersion: (): Promise<string> => ipcRenderer.invoke('app:get-version')
}

const authAPI = {
  login: (creds: unknown): Promise<unknown> => ipcRenderer.invoke('auth:login', creds),
  oauthLogin: (provider: string): Promise<unknown> => ipcRenderer.invoke('auth:oauth', provider),
  continueOffline: (): Promise<unknown> => ipcRenderer.invoke('auth:offline'),
  windowMinimize: (): void => ipcRenderer.send('window:minimize'),
  windowMaximize: (): void => ipcRenderer.send('window:toggle-maximize'),
  windowClose: (): void => ipcRenderer.send('window:close'),
  openIdeWindow: (payload: { folderName: string; folderPath: string }): Promise<{ success: boolean }> =>
    ipcRenderer.invoke('window:open-ide', payload)
}

// Use `contextBridge` APIs to expose Electron APIs to
// renderer only if context isolation is enabled, otherwise
// just add to the DOM global.
if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('electron', electronAPI)
    contextBridge.exposeInMainWorld('api', api)
    contextBridge.exposeInMainWorld('electronAPI', authAPI)
    contextBridge.exposeInMainWorld('voxdev', voxdevAPI)
  } catch (error) {
    console.error(error)
  }
} else {
  // @ts-ignore (define in dts)
  window.electron = electronAPI
  // @ts-ignore (define in dts)
  window.api = api
  // @ts-ignore (define in dts)
  window.electronAPI = authAPI
  // @ts-ignore (define in dts)
  window.voxdev = voxdevAPI
}
