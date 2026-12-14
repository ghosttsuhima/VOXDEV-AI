// electron/preload.ts
import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'

export interface DirEntry {
  name: string
  path: string
  isDirectory: boolean
}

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
  openIdeWindow: (payload: { folderName: string; folderPath: string }): Promise<{
    success: boolean
    mode?: 'voxdev-shell' | 'classic' | 'code-server'
  }> => ipcRenderer.invoke('window:open-ide', payload),
  openClassicIde: (payload: { folderName: string; folderPath: string }): Promise<{
    success: boolean
    mode?: 'classic'
  }> => ipcRenderer.invoke('window:open-classic-ide', payload),
  workbenchStart: (payload: {
    folderPath: string
    openFilePath?: string | null
  }): Promise<{ url: string; port: number } | { error: string }> =>
    ipcRenderer.invoke('workbench:start', payload),
  workbenchDebrandCss: (): Promise<string> => ipcRenderer.invoke('workbench:debrand-css'),
  capturePage: (): Promise<{ pngBase64: string } | { error: string }> =>
    ipcRenderer.invoke('window:capture-page'),

  listDir: (dirPath: string): Promise<DirEntry[]> => ipcRenderer.invoke('fs:list-dir', dirPath),
  readFile: (filePath: string): Promise<string> => ipcRenderer.invoke('fs:read-file', filePath),
  writeFile: (payload: { path: string; content: string }): Promise<{ success: boolean }> =>
    ipcRenderer.invoke('fs:write-file', payload),
  createFile: (payload: {
    path: string
    content?: string
  }): Promise<{ success: boolean; created: boolean }> =>
    ipcRenderer.invoke('fs:create-file', payload),
  mkdir: (payload: { path: string }): Promise<{ success: boolean }> =>
    ipcRenderer.invoke('fs:mkdir', payload),
  pathExists: (targetPath: string): Promise<boolean> => ipcRenderer.invoke('fs:path-exists', targetPath),
  ensureWorkspace: (payload: {
    folderName?: string
    folderPath?: string
  }): Promise<{ folderName: string; folderPath: string; created: boolean; fallback: boolean }> =>
    ipcRenderer.invoke('fs:ensure-workspace', payload),
  saveAs: (payload: {
    defaultPath?: string
    content: string
    workspaceRoot?: string
  }): Promise<{ path: string; name: string } | null> => ipcRenderer.invoke('fs:save-as', payload),

  terminalCreate: (payload: {
    cwd?: string
    cols?: number
    rows?: number
  }): Promise<{ id: string; backend: 'node-pty' | 'pipe' }> =>
    ipcRenderer.invoke('terminal:create', payload),
  terminalWrite: (payload: { id: string; data: string }): void =>
    ipcRenderer.send('terminal:write', payload),
  terminalResize: (payload: { id: string; cols: number; rows: number }): void =>
    ipcRenderer.send('terminal:resize', payload),
  terminalKill: (payload: { id: string }): void => ipcRenderer.send('terminal:kill', payload),
  onTerminalData: (handler: (payload: { id: string; data: string }) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: { id: string; data: string }): void => {
      handler(payload)
    }
    ipcRenderer.on('terminal:data', listener)
    return () => ipcRenderer.removeListener('terminal:data', listener)
  },
  onTerminalExit: (handler: (payload: { id: string; exitCode: number }) => void): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      payload: { id: string; exitCode: number }
    ): void => {
      handler(payload)
    }
    ipcRenderer.on('terminal:exit', listener)
    return () => ipcRenderer.removeListener('terminal:exit', listener)
  },

  /** F5 / Ctrl+F5 forwarded from the Full engine webview guest. */
  onRunActiveFile: (handler: () => void): (() => void) => {
    const listener = (): void => {
      handler()
    }
    ipcRenderer.on('ide:run-active-file', listener)
    return () => ipcRenderer.removeListener('ide:run-active-file', listener)
  },

  aiSettingsGet: (): Promise<{
    provider: 'groq' | 'google' | 'openrouter'
    model: string
    settingsDir: string
    projectSecretsDir: string | null
    projectRoot: string | null
    defaultModel: string
    defaultProvider: 'groq' | 'google' | 'openrouter'
    hasApiKey: boolean
    hasGroqKey: boolean
    hasGoogleKey: boolean
    hasOpenRouterKey: boolean
    agentLabels: { groq: string; google: string; openrouter: string }
  }> => ipcRenderer.invoke('ai-settings:get'),
  aiSettingsRegisterProject: (payload: { folderPath: string }): Promise<{
    provider: 'groq' | 'google' | 'openrouter'
    model: string
    settingsDir: string
    projectSecretsDir: string | null
    projectRoot: string | null
    defaultModel: string
    defaultProvider: 'groq' | 'google' | 'openrouter'
    hasApiKey: boolean
    hasGroqKey: boolean
    hasGoogleKey: boolean
    hasOpenRouterKey: boolean
    agentLabels: { groq: string; google: string; openrouter: string }
  }> => ipcRenderer.invoke('ai-settings:register-project', payload),
  aiSettingsSetProvider: (payload: { provider: 'groq' | 'google' | 'openrouter' }): Promise<{
    provider: 'groq' | 'google' | 'openrouter'
    model: string
    settingsDir: string
    projectSecretsDir: string | null
    projectRoot: string | null
    defaultModel: string
    defaultProvider: 'groq' | 'google' | 'openrouter'
    hasApiKey: boolean
    hasGroqKey: boolean
    hasGoogleKey: boolean
    hasOpenRouterKey: boolean
    agentLabels: { groq: string; google: string; openrouter: string }
  }> => ipcRenderer.invoke('ai-settings:set-provider', payload),
  aiSettingsSetKey: (payload: {
    key: string
    provider?: 'groq' | 'google' | 'openrouter'
    agentLabel?: string
  }): Promise<{
    ok: boolean
    hasApiKey?: boolean
    hasGroqKey?: boolean
    hasGoogleKey?: boolean
    hasOpenRouterKey?: boolean
    provider?: 'groq' | 'google' | 'openrouter'
    agentLabels?: { groq: string; google: string; openrouter: string }
    labelOnly?: boolean
    reboundFrom?: 'groq' | 'google' | 'openrouter'
    reboundTo?: 'groq' | 'google' | 'openrouter'
    reboundMessage?: string
    error?: string
  }> => ipcRenderer.invoke('ai-settings:set-key', payload),
  aiSettingsSetAgentLabel: (payload: {
    provider?: 'groq' | 'google' | 'openrouter'
    agentLabel?: string
  }): Promise<{
    ok: boolean
    provider: 'groq' | 'google' | 'openrouter'
    model: string
    hasGroqKey: boolean
    hasGoogleKey: boolean
    hasOpenRouterKey: boolean
    agentLabels: { groq: string; google: string; openrouter: string }
    error?: string
  }> => ipcRenderer.invoke('ai-settings:set-agent-label', payload),
  aiSettingsClearKey: (payload?: {
    provider?: 'groq' | 'google' | 'openrouter'
  }): Promise<{
    ok: boolean
    hasGroqKey?: boolean
    hasGoogleKey?: boolean
    hasOpenRouterKey?: boolean
    agentLabels?: { groq: string; google: string; openrouter: string }
    error?: string
  }> => ipcRenderer.invoke('ai-settings:clear-key', payload),
  aiSettingsSetModel: (payload: { model: string }): Promise<{
    provider: 'groq' | 'google' | 'openrouter'
    model: string
    settingsDir: string
    defaultModel: string
    defaultProvider: 'groq' | 'google' | 'openrouter'
    hasApiKey: boolean
    hasGroqKey: boolean
    hasGoogleKey: boolean
    hasOpenRouterKey: boolean
    agentLabels: { groq: string; google: string; openrouter: string }
  }> => ipcRenderer.invoke('ai-settings:set-model', payload),

  aiAsk: (payload: {
    question: string
    file?: { name: string; path?: string; content: string; version?: number } | null
    model?: string
    provider?: 'groq' | 'google' | 'openrouter'
  }): Promise<
    | {
        ok: true
        text: string
        proposal?: {
          id: string
          fileName: string
          filePath?: string
          originalContent: string
          proposedContent: string
          version?: number
          diffPreview: string
        }
      }
    | { ok: false; error: string }
  > => ipcRenderer.invoke('ai:ask', payload),
  aiListModels: (): Promise<{
    ok: true
    models: Array<{
      id: string
      label: string
      provider: 'groq' | 'google' | 'openrouter'
      source: 'api' | 'fallback'
    }>
    hasGroqKey: boolean
    hasGoogleKey: boolean
    hasOpenRouterKey: boolean
    errors: Partial<Record<'groq' | 'google' | 'openrouter', string>>
  }> => ipcRenderer.invoke('ai:list-models'),
  aiClearHistory: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('ai:clear-history')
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
