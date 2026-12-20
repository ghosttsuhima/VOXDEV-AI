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

export type SavedAgent = {
  id: string
  name: string
  provider: 'groq' | 'google' | 'openrouter'
  model?: string
}

export type VoiceSettings = {
  enabled: boolean
  voiceId: string
  model: string
}

export type AiSettingsSnapshot = {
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
  hasDeepgramKey: boolean
  hasVoiceKey: boolean
  voiceProviderLabel: string
  voiceModel: string
  voice: VoiceSettings
  heygenVoices: string[]
  agentLabels: { groq: string; google: string; openrouter: string }
  agents: SavedAgent[]
  activeAgentId: string | null
}

export interface ElectronAPI {
  login: (credentials: LoginCredentials) => Promise<LoginResponse>
  oauthLogin: (provider: 'github' | 'google') => Promise<LoginResponse>
  continueOffline: () => Promise<void>
  windowMinimize?: () => void
  windowMaximize?: () => void
  windowClose?: () => void
  openHomeWindow?: () => Promise<{ success: boolean }>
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

  aiSettingsGet?: () => Promise<AiSettingsSnapshot>
  aiSettingsRegisterProject?: (payload: { folderPath: string }) => Promise<AiSettingsSnapshot>
  aiSettingsSetProvider?: (payload: {
    provider: 'groq' | 'google' | 'openrouter'
    agentId?: string
  }) => Promise<AiSettingsSnapshot>
  aiSettingsSetKey?: (payload: {
    key: string
    provider?: 'groq' | 'google' | 'openrouter'
    agentLabel?: string
    agentId?: string
  }) => Promise<{
    ok: boolean
    hasApiKey?: boolean
    hasGroqKey?: boolean
    hasGoogleKey?: boolean
    hasOpenRouterKey?: boolean
    provider?: 'groq' | 'google' | 'openrouter'
    agentLabels?: { groq: string; google: string; openrouter: string }
    agents?: SavedAgent[]
    activeAgentId?: string | null
    labelOnly?: boolean
    reboundFrom?: 'groq' | 'google' | 'openrouter'
    reboundTo?: 'groq' | 'google' | 'openrouter'
    reboundMessage?: string
    error?: string
  }>
  aiSettingsSetAgentLabel?: (payload: {
    provider?: 'groq' | 'google' | 'openrouter'
    agentLabel?: string
    agentId?: string
  }) => Promise<AiSettingsSnapshot & { ok: boolean; error?: string }>
  aiSettingsRemoveAgent?: (payload: {
    agentId: string
  }) => Promise<AiSettingsSnapshot & { ok: boolean; error?: string }>
  aiSettingsClearKey?: (payload?: {
    provider?: 'groq' | 'google' | 'openrouter'
  }) => Promise<{
    ok: boolean
    hasGroqKey?: boolean
    hasGoogleKey?: boolean
    hasOpenRouterKey?: boolean
    agentLabels?: { groq: string; google: string; openrouter: string }
    agents?: SavedAgent[]
    error?: string
  }>
  aiSettingsSetModel?: (payload: { model: string }) => Promise<AiSettingsSnapshot>
  aiSettingsSetDeepgramKey?: (payload: {
    key: string
  }) => Promise<AiSettingsSnapshot & { ok: boolean; error?: string }>
  aiSettingsClearDeepgramKey?: () => Promise<AiSettingsSnapshot & { ok: boolean; error?: string }>
  aiSettingsSetVoiceKey?: (payload: {
    key: string
  }) => Promise<AiSettingsSnapshot & { ok: boolean; error?: string }>
  aiSettingsClearVoiceKey?: () => Promise<AiSettingsSnapshot & { ok: boolean; error?: string }>
  aiSettingsSetVoice?: (payload: {
    enabled?: boolean
    voiceId?: string
    model?: string
  }) => Promise<AiSettingsSnapshot & { ok: boolean; error?: string }>
  aiListModels?: () => Promise<{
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
  }>
  aiAsk?: (payload: {
    question: string
    file?: { name: string; path?: string; content: string; version?: number } | null
    model?: string
    provider?: 'groq' | 'google' | 'openrouter'
    workspaceRoot?: string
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
        fileAction?: {
          id: string
          kind: 'write' | 'delete' | 'mkdir' | 'command'
          path: string
          originalContent: string
          proposedContent: string
          isDirectory: boolean
          diffPreview: string
        }
        switchedFrom?: { name: string; provider: 'groq' | 'google' | 'openrouter' }
        switchedTo?: { id: string; name: string; provider: 'groq' | 'google' | 'openrouter' }
        autoRoute?: string
        autoAgent?: { id: string; name: string; provider: 'groq' | 'google' | 'openrouter'; model: string }
      }
    | { ok: false; error: string }
  >
  aiClearHistory?: () => Promise<{ ok: boolean }>
  aiApplyFileAction?: (payload: {
    id: string
    approve: boolean
  }) => Promise<
    | {
        ok: true
        text: string
        followText?: string
        fileAction?: {
          id: string
          kind: 'write' | 'delete' | 'mkdir' | 'command'
          path: string
          originalContent: string
          proposedContent: string
          isDirectory: boolean
          diffPreview: string
        }
      }
    | { ok: false; error: string }
  >
  aiStt?: (payload: {
    audioBase64: string
    format?: string
    language?: string
  }) => Promise<
    | {
        ok: true
        text: string
        backend: 'deepgram' | 'groq' | 'openrouter' | 'gemini'
        model: string
        providerLabel: string
      }
    | { ok: false; error: string; status?: number; backend?: 'deepgram' | 'groq' | 'openrouter' | 'gemini' }
  >
  aiSttStatus?: () => Promise<{
    ok: true
    hasDeepgramKey: boolean
    hasGroqKey: boolean
    hasGoogleKey: boolean
    hasOpenRouterKey: boolean
    hasVoiceKey: boolean
    preferredBackend: 'deepgram' | 'groq' | 'gemini' | 'openrouter' | null
  }>
  aiTts?: (payload: {
    text: string
    voice?: string
  }) => Promise<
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
  >
  aiTtsStatus?: () => Promise<{
    ok: true
    enabled: boolean
    hasVoiceKey: boolean
    hasFallbackOpenRouterKey: boolean
    providerLabel: string
    model: string
    voiceId: string
  }>
  wakeStatus?: () => Promise<{ ok: boolean; engine: 'windows' | 'none' }>
  wakePause?: () => Promise<{ ok: boolean }>
  wakeResume?: () => Promise<{ ok: boolean }>
  onWakeHeard?: (handler: (payload: { phrase: string }) => void) => () => void
  voiceMicId?: () => Promise<number>
  voiceMicState?: () => Promise<{ ownerId: number | null; role: 'home' | 'ide' | null }>
  voiceClaimMic?: (payload: {
    role: 'home' | 'ide'
    steal?: boolean
  }) => Promise<{ ok: boolean; ownerId: number | null; role: 'home' | 'ide' | null }>
  voiceReleaseMic?: () => Promise<{ ownerId: number | null; role: 'home' | 'ide' | null }>
  onVoiceMicChanged?: (
    handler: (state: { ownerId: number | null; role: 'home' | 'ide' | null }) => void
  ) => () => void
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
