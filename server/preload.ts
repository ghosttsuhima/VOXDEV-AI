// electron/preload.ts
import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'
import type { SettingsApi } from '../shared/appPrefs'

export interface DirEntry {
  name: string
  path: string
  isDirectory: boolean
}

type SavedAgent = {
  id: string
  name: string
  provider: 'groq' | 'google' | 'openrouter' | 'nvidia'
  model?: string
}

type VoiceSettings = {
  enabled: boolean
  voiceId: string
  model: string
}

type AiSettingsSnapshot = {
  provider: 'groq' | 'google' | 'openrouter' | 'nvidia'
  model: string
  settingsDir: string
  projectSecretsDir: string | null
  projectRoot: string | null
  defaultModel: string
  defaultProvider: 'groq' | 'google' | 'openrouter' | 'nvidia'
  hasApiKey: boolean
  hasGroqKey: boolean
  hasGoogleKey: boolean
  hasOpenRouterKey: boolean
  hasNvidiaKey: boolean
  hasVoiceKey: boolean
  hasSerperKey: boolean
  voiceProviderLabel: string
  voiceModel: string
  voice: VoiceSettings
  agentLabels: { groq: string; google: string; openrouter: string; nvidia: string }
  agents: SavedAgent[]
  activeAgentId: string | null
  teamApi?: boolean
  teamAgents?: Array<{ name: string; provider: 'groq' | 'google' | 'openrouter' | 'nvidia'; model: string; role: string }>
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

function listen<T>(channel: string): (handler: (payload: T) => void) => () => void {
  return (handler) => {
    const listener = (_event: unknown, payload: T): void => handler(payload)
    ipcRenderer.on(channel, listener)
    return () => ipcRenderer.removeListener(channel, listener)
  }
}

const settingsAPI: SettingsApi = {
  sync: (prefs) => ipcRenderer.invoke('settings:sync', prefs),
  notify: (payload) => ipcRenderer.invoke('settings:notify', payload),
  setZoom: (factor) => ipcRenderer.send('settings:zoom', factor),
  copyText: (text) => ipcRenderer.invoke('settings:copy', text),
  openExternal: (url) => ipcRenderer.invoke('settings:open-external', url),
  openDocs: () => ipcRenderer.invoke('settings:open-docs'),
  revealPath: (path) => ipcRenderer.invoke('settings:reveal', path),
  usage: () => ipcRenderer.invoke('settings:usage'),
  resetUsage: () => ipcRenderer.invoke('settings:reset-usage'),
  diagnostics: () => ipcRenderer.invoke('settings:diagnostics'),
  codebaseStats: (root) => ipcRenderer.invoke('settings:codebase', root),
  createIgnoreFile: (root) => ipcRenderer.invoke('settings:create-ignore', root),
  gitInfo: (root) => ipcRenderer.invoke('settings:git', root),
  builtinRules: () => ipcRenderer.invoke('settings:builtin-rules'),
  projectRuleFiles: (root) => ipcRenderer.invoke('settings:project-rules', root),
  voices: () => ipcRenderer.invoke('settings:voices'),
  addModel: (payload) => ipcRenderer.invoke('settings:add-model', payload),
  exportSettings: (json) => ipcRenderer.invoke('settings:export', json),
  importSettings: () => ipcRenderer.invoke('settings:import'),
  pickSound: () => ipcRenderer.invoke('settings:pick-sound'),
  importVscode: () => ipcRenderer.invoke('settings:import-vscode'),
  onToolApproval: listen('settings:tool-approval'),
  onToolApprovalDone: listen('settings:tool-approval-done'),
  answerToolApproval: (payload) => ipcRenderer.invoke('settings:answer-tool-approval', payload),
  onOpenSettings: listen('settings:open')
}

const authAPI = {
  settings: settingsAPI,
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

  aiSettingsGet: (): Promise<AiSettingsSnapshot> => ipcRenderer.invoke('ai-settings:get'),
  aiSettingsRegisterProject: (payload: {
    folderPath: string
  }): Promise<AiSettingsSnapshot> => ipcRenderer.invoke('ai-settings:register-project', payload),
  aiSettingsSetProvider: (payload: {
    provider: 'groq' | 'google' | 'openrouter' | 'nvidia'
    agentId?: string
  }): Promise<AiSettingsSnapshot> => ipcRenderer.invoke('ai-settings:set-provider', payload),
  aiSettingsSetKey: (payload: {
    key: string
    provider?: 'groq' | 'google' | 'openrouter' | 'nvidia'
    agentLabel?: string
    agentId?: string
  }): Promise<{
    ok: boolean
    hasApiKey?: boolean
    hasGroqKey?: boolean
    hasGoogleKey?: boolean
    hasOpenRouterKey?: boolean
    hasNvidiaKey?: boolean
    provider?: 'groq' | 'google' | 'openrouter' | 'nvidia'
    agentLabels?: { groq: string; google: string; openrouter: string; nvidia: string }
    agents?: SavedAgent[]
    activeAgentId?: string | null
    labelOnly?: boolean
    reboundFrom?: 'groq' | 'google' | 'openrouter' | 'nvidia'
    reboundTo?: 'groq' | 'google' | 'openrouter' | 'nvidia'
    reboundMessage?: string
    error?: string
  }> => ipcRenderer.invoke('ai-settings:set-key', payload),
  aiSettingsSetAgentLabel: (payload: {
    provider?: 'groq' | 'google' | 'openrouter' | 'nvidia'
    agentLabel?: string
    agentId?: string
  }): Promise<AiSettingsSnapshot & { ok: boolean; error?: string }> =>
    ipcRenderer.invoke('ai-settings:set-agent-label', payload),
  aiSettingsRemoveAgent: (payload: {
    agentId: string
  }): Promise<AiSettingsSnapshot & { ok: boolean; error?: string }> =>
    ipcRenderer.invoke('ai-settings:remove-agent', payload),
  aiSettingsClearKey: (payload?: {
    provider?: 'groq' | 'google' | 'openrouter' | 'nvidia'
  }): Promise<{
    ok: boolean
    hasGroqKey?: boolean
    hasGoogleKey?: boolean
    hasOpenRouterKey?: boolean
    hasNvidiaKey?: boolean
    agentLabels?: { groq: string; google: string; openrouter: string; nvidia: string }
    agents?: SavedAgent[]
    error?: string
  }> => ipcRenderer.invoke('ai-settings:clear-key', payload),
  aiSettingsSetModel: (payload: { model: string }): Promise<AiSettingsSnapshot> =>
    ipcRenderer.invoke('ai-settings:set-model', payload),
  aiSettingsSetVoiceKey: (payload: {
    key: string
  }): Promise<AiSettingsSnapshot & { ok: boolean; error?: string }> =>
    ipcRenderer.invoke('ai-settings:set-voice-key', payload),
  aiSettingsClearVoiceKey: (): Promise<AiSettingsSnapshot & { ok: boolean; error?: string }> =>
    ipcRenderer.invoke('ai-settings:clear-voice-key'),
  aiSettingsSetSerperKey: (payload: {
    key: string
  }): Promise<AiSettingsSnapshot & { ok: boolean; error?: string }> =>
    ipcRenderer.invoke('ai-settings:set-serper-key', payload),
  aiSettingsClearSerperKey: (): Promise<AiSettingsSnapshot & { ok: boolean; error?: string }> =>
    ipcRenderer.invoke('ai-settings:clear-serper-key'),
  aiSettingsSetVoice: (payload: {
    enabled?: boolean
    voiceId?: string
    model?: string
  }): Promise<AiSettingsSnapshot & { ok: boolean; error?: string }> =>
    ipcRenderer.invoke('ai-settings:set-voice', payload),

  aiApplyWrite: (payload: {
    workspaceRoot: string
    path: string
    content: string
  }): Promise<{ ok: true } | { ok: false; error: string }> => ipcRenderer.invoke('ai:apply-write', payload),
  aiAsk: (payload: {
    question: string
    file?: { name: string; path?: string; content: string; version?: number } | null
    model?: string
    provider?: 'groq' | 'google' | 'openrouter' | 'nvidia'
    workspaceRoot?: string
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
        switchedFrom?: { name: string; provider: 'groq' | 'google' | 'openrouter' | 'nvidia' }
        switchedTo?: { id: string; name: string; provider: 'groq' | 'google' | 'openrouter' | 'nvidia' }
        approval?: { id: string; path: string; summary: string }
        download?: { folderName: string; folderPath: string; zipPath: string }
        preview?: { url: string; folderName: string; folderPath: string }
        code?: string
      }
    | { ok: false; error: string }
  > => ipcRenderer.invoke('ai:ask', payload),
  aiDownloadProject: (payload: {
    zipPath: string
    folderName: string
  }): Promise<{ ok: true; path: string } | { ok: false; error: string }> =>
    ipcRenderer.invoke('ai:download-project', payload),
  aiAbort: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('ai:abort'),
  aiApproveTask: (payload: { id: string }): Promise<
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
        download?: { folderName: string; folderPath: string; zipPath: string }
        preview?: { url: string; folderName: string; folderPath: string }
        code?: string
      }
    | { ok: false; error: string }
  > => ipcRenderer.invoke('ai:approve-task', payload),
  aiRejectTask: (payload: { id: string }): Promise<{ ok: true; text: string } | { ok: false; error: string }> =>
    ipcRenderer.invoke('ai:reject-task', payload),
  aiListModels: (): Promise<{
    ok: true
    models: Array<{
      id: string
      label: string
      provider: 'groq' | 'google' | 'openrouter' | 'nvidia'
      source: 'api' | 'fallback'
    }>
    hasGroqKey: boolean
    hasGoogleKey: boolean
    hasOpenRouterKey: boolean
    hasNvidiaKey: boolean
    errors: Partial<Record<'groq' | 'google' | 'openrouter' | 'nvidia', string>>
  }> => ipcRenderer.invoke('ai:list-models'),
  aiClearHistory: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('ai:clear-history'),
  aiStt: (payload: {
    audioBase64: string
    format?: string
    language?: string
  }): Promise<
    | {
        ok: true
        text: string
        backend: 'elevenlabs'
        model: string
        providerLabel: string
      }
    | { ok: false; error: string; status?: number; backend?: 'elevenlabs' }
  > => ipcRenderer.invoke('ai:stt', payload),
  aiSttStatus: (): Promise<{
    ok: true
    hasGroqKey: boolean
    hasOpenRouterKey: boolean
    hasVoiceKey: boolean
    preferredBackend: 'elevenlabs' | null
  }> => ipcRenderer.invoke('ai:stt-status'),
  aiSts: (payload: {
    audioBase64: string
    format?: string
    voice?: string
  }): Promise<
    | {
        ok: true
        audioBase64: string
        mimeType: string
        sampleRate: number
        model: string
        voice: string
        providerLabel: string
        bytes: number
      }
    | { ok: false; error: string; status?: number }
  > => ipcRenderer.invoke('ai:sts', payload),
  aiTts: (payload: {
    text: string
    voice?: string
  }): Promise<
    | {
        ok: true
        audioBase64: string
        mimeType: string
        sampleRate: number
        model: string
        voice: string
        providerLabel: string
        bytes: number
      }
    | { ok: false; error: string; status?: number }
  > => ipcRenderer.invoke('ai:tts', payload),
  aiTtsStatus: (): Promise<{
    ok: true
    enabled: boolean
    hasVoiceKey: boolean
    hasFallbackOpenRouterKey: boolean
    providerLabel: string
    model: string
    voiceId: string
  }> => ipcRenderer.invoke('ai:tts-status'),
  wakeStatus: (): Promise<{ ok: boolean; engine: 'windows' | 'none' }> =>
    ipcRenderer.invoke('wake:status'),
  wakePause: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('wake:pause'),
  wakeResume: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('wake:resume'),
  wakeStopListen: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('wake:stop-listen'),
  wakeWakeListen: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('wake:wake-listen'),
  onWakeHeard: (handler: (payload: { phrase: string }) => void): (() => void) => {
    const listener = (_event: unknown, payload: { phrase: string }): void => handler(payload)
    ipcRenderer.on('wake:heard', listener)
    return () => ipcRenderer.removeListener('wake:heard', listener)
  },
  onWakeCandidate: (
    handler: (payload: { phrase: string; wavBase64: string }) => void
  ): (() => void) => {
    const listener = (
      _event: unknown,
      payload: { phrase: string; wavBase64: string }
    ): void => handler(payload)
    ipcRenderer.on('wake:candidate', listener)
    return () => ipcRenderer.removeListener('wake:candidate', listener)
  },
  reportWakeConfirm: (payload: {
    phrase: string
    ok: boolean
    score: number
    ms?: number
    error?: string
  }): void => {
    ipcRenderer.send('wake:confirm-log', payload)
  },
  onStopHeard: (handler: (payload: { phrase: string }) => void): (() => void) => {
    const listener = (_event: unknown, payload: { phrase: string }): void => handler(payload)
    ipcRenderer.on('stop:heard', listener)
    return () => ipcRenderer.removeListener('stop:heard', listener)
  },
  speakWithElevenLabs: async (payload: {
    text: string
    voiceId?: string
  }): Promise<Uint8Array> => {
    const result = (await ipcRenderer.invoke('ai:tts', {
      text: payload.text,
      voice: payload.voiceId
    })) as
      | { ok: true; audioBase64: string }
      | { ok: false; error: string }
    if (!result.ok) throw new Error(result.error || 'ElevenLabs TTS failed')
    const binary = atob(result.audioBase64)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    return bytes
  }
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
