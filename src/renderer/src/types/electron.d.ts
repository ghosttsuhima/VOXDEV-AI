export interface LoginCredentials {
  email: string
  password: string
  rememberMe: boolean
}

export interface LoginResponse {
  success: boolean
  user?: {
    id: string
    name: string
    email: string
  }
  error?: string
}

export interface DirEntry {
  name: string
  path: string
  isDirectory: boolean
}

export interface ElectronAPI {
  login: (credentials: LoginCredentials) => Promise<LoginResponse>
  oauthLogin: (provider: 'github' | 'google') => Promise<LoginResponse>
  continueOffline: () => Promise<void>
  windowMinimize?: () => void
  windowMaximize?: () => void
  windowClose?: () => void
  openIdeWindow?: (payload: { folderName: string; folderPath: string }) => Promise<{
    success: boolean
    mode?: 'voxdev-shell' | 'classic' | 'code-server'
  }>
  openClassicIde?: (payload: { folderName: string; folderPath: string }) => Promise<{
    success: boolean
    mode?: 'classic'
  }>
  workbenchStart?: (payload: {
    folderPath: string
    openFilePath?: string | null
  }) => Promise<{ url: string; port: number } | { error: string }>
  workbenchDebrandCss?: () => Promise<string>
  capturePage?: () => Promise<{ pngBase64: string } | { error: string }>

  listDir?: (dirPath: string) => Promise<DirEntry[]>
  readFile?: (filePath: string) => Promise<string>
  writeFile?: (payload: { path: string; content: string }) => Promise<{ success: boolean }>
  createFile?: (payload: {
    path: string
    content?: string
  }) => Promise<{ success: boolean; created: boolean }>
  mkdir?: (payload: { path: string }) => Promise<{ success: boolean }>
  pathExists?: (targetPath: string) => Promise<boolean>
  ensureWorkspace?: (payload: {
    folderName?: string
    folderPath?: string
  }) => Promise<{ folderName: string; folderPath: string; created: boolean; fallback: boolean }>
  saveAs?: (payload: {
    defaultPath?: string
    content: string
    workspaceRoot?: string
  }) => Promise<{ path: string; name: string } | null>

  terminalCreate?: (payload: {
    cwd?: string
    cols?: number
    rows?: number
  }) => Promise<{ id: string; backend: 'node-pty' | 'pipe' }>
  terminalWrite?: (payload: { id: string; data: string }) => void
  terminalResize?: (payload: { id: string; cols: number; rows: number }) => void
  terminalKill?: (payload: { id: string }) => void
  onTerminalData?: (handler: (payload: { id: string; data: string }) => void) => () => void
  onTerminalExit?: (handler: (payload: { id: string; exitCode: number }) => void) => () => void
  onRunActiveFile?: (handler: () => void) => () => void

  aiSettingsGet?: () => Promise<{
    provider: 'groq' | 'google'
    model: string
    settingsDir: string
    projectSecretsDir: string | null
    projectRoot: string | null
    defaultModel: string
    defaultProvider: 'groq' | 'google'
    hasApiKey: boolean
    hasGroqKey: boolean
    hasGoogleKey: boolean
  }>
  aiSettingsRegisterProject?: (payload: { folderPath: string }) => Promise<{
    provider: 'groq' | 'google'
    model: string
    settingsDir: string
    projectSecretsDir: string | null
    projectRoot: string | null
    defaultModel: string
    defaultProvider: 'groq' | 'google'
    hasApiKey: boolean
    hasGroqKey: boolean
    hasGoogleKey: boolean
  }>
  aiSettingsSetProvider?: (payload: { provider: 'groq' | 'google' }) => Promise<{
    provider: 'groq' | 'google'
    model: string
    settingsDir: string
    projectSecretsDir: string | null
    projectRoot: string | null
    defaultModel: string
    defaultProvider: 'groq' | 'google'
    hasApiKey: boolean
    hasGroqKey: boolean
    hasGoogleKey: boolean
  }>
  aiSettingsSetKey?: (payload: {
    key: string
    provider?: 'groq' | 'google'
  }) => Promise<{
    ok: boolean
    hasApiKey?: boolean
    hasGroqKey?: boolean
    hasGoogleKey?: boolean
    provider?: 'groq' | 'google'
    error?: string
  }>
  aiSettingsClearKey?: (payload?: {
    provider?: 'groq' | 'google'
  }) => Promise<{
    ok: boolean
    hasGroqKey?: boolean
    hasGoogleKey?: boolean
    error?: string
  }>
  aiSettingsSetModel?: (payload: { model: string }) => Promise<{
    provider: 'groq' | 'google'
    model: string
    settingsDir: string
    defaultModel: string
    defaultProvider: 'groq' | 'google'
    hasApiKey: boolean
    hasGroqKey: boolean
    hasGoogleKey: boolean
  }>
  aiListModels?: () => Promise<{
    ok: true
    models: Array<{
      id: string
      label: string
      provider: 'groq' | 'google'
      source: 'api' | 'fallback'
    }>
    hasGroqKey: boolean
    hasGoogleKey: boolean
    errors: Partial<Record<'groq' | 'google', string>>
  }>
  aiAsk?: (payload: {
    question: string
    file?: { name: string; path?: string; content: string; version?: number } | null
    model?: string
    provider?: 'groq' | 'google'
  }) => Promise<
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
  >
  aiClearHistory?: () => Promise<{ ok: boolean }>
}

export interface VoxdevAPI {
  getAppVersion: () => Promise<string>
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI
    voxdev?: VoxdevAPI
  }
}

export {}
