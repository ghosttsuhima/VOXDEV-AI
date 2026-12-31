export interface LoginCredentials {
  email: string
  password: string
  rememberMe: boolean
}

export type PlanTier = 'FREE' | 'PRO' | 'TEAM'

export type ModelProvider = 'groq' | 'google' | 'openrouter' | 'zai'

export interface CatalogModel {
  provider: ModelProvider
  providerLabel: string
  id: string
  label: string
  free: boolean
  enabled: boolean
  hasKey: boolean
}

export interface CloudUser {
  id: string
  name: string
  email: string
  planTier?: PlanTier
  role?: 'USER' | 'SUPER_ADMIN'
  status?: 'ACTIVE' | 'SUSPENDED'
}

export interface LoginResponse {
  success: boolean
  user?: CloudUser
  error?: string
}

export type QuotaBucket = { used: number; limit: number; remaining: number }

export interface RuntimeConfig {
  user: CloudUser
  plan: {
    tier: PlanTier
    dailyChatLimit: number
    dailyProModelLimit: number
    dailyVoiceSecondsLimit: number
    maxContextChars: number
    webSearchEnabled: boolean
  }
  models: Array<{
    slug: string
    displayName: string
    provider: 'GROQ' | 'GEMINI' | 'OPENROUTER' | 'OLLAMA_CLOUD'
    minPlan: 'FREE' | 'PRO'
    isAutoModeCandidate: boolean
    priorityOrder: number
    fallbackSlug: string | null
    accessible: boolean
  }>
  autoModel: string | null
  voice: {
    sttProvider: string
    ttsProvider: string
    maxRecordSeconds: number
    vadSilenceMs: number
    languages: Array<{ code: string; name: string; defaultVoiceId: string; enabled: boolean }>
  }
  system: {
    announcementBanner: string | null
    featureFlags: Record<string, boolean | number | string>
    minSupportedIdeVersion: string
    forceUpdate: boolean
    serviceDegraded: boolean
  }
  quota: {
    chat: QuotaBucket
    proModel: QuotaBucket
    voiceSeconds: QuotaBucket
    windowStart: string
    resetsAt: string
  }
  fetchedAt: string
}

export type AdminResponse<T = unknown> = { ok: boolean; status: number; data: T; error?: string }

export interface DirEntry {
  name: string
  path: string
  isDirectory: boolean
}

export type SavedAgent = {
  id: string
  name: string
  provider: 'groq' | 'google' | 'openrouter'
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
  register?: (payload: {
    email: string
    password: string
    name?: string
    rememberMe: boolean
  }) => Promise<LoginResponse>
  oauthLogin: (provider: 'github' | 'google') => Promise<LoginResponse>
  continueOffline: () => Promise<void>
  authSession?: () => Promise<CloudUser | null>
  authLogout?: () => Promise<{ ok: boolean }>
  cloudRuntimeConfig?: (payload?: { force?: boolean }) => Promise<RuntimeConfig | null>
  adminRequest?: <T = unknown>(payload: {
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
    path: string
    body?: unknown
  }) => Promise<AdminResponse<T>>
  openAdminWindow?: () => Promise<{ success: boolean }>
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
  aiModelCatalog?: () => Promise<CatalogModel[]>
  aiSettingsKeyStatus?: () => Promise<Record<ModelProvider, boolean>>
  aiSettingsSaveProviderKey?: (payload: { provider: ModelProvider; key: string }) => Promise<{
    ok: boolean
    status: Record<ModelProvider, boolean>
    error?: string
  }>
  aiAsk?: (payload: {
    question: string
    file?: { name: string; path?: string; content: string; version?: number } | null
    model?: string
    provider?: ModelProvider
    catalogModel?: boolean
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
    | { ok: false; error: string; code?: 'RATE_LIMIT' | 'MISSING_KEY' }
  >
  aiClearHistory?: () => Promise<{ ok: boolean }>
  aiStt?: (payload: {
    audioBase64: string
    format?: string
    language?: string
    durationSeconds?: number
  }) => Promise<
    | {
        ok: true
        text: string
        backend: 'groq' | 'openrouter'
        model: string
        providerLabel: string
      }
    | { ok: false; error: string; status?: number; backend?: 'groq' | 'openrouter' }
  >
  aiSttStatus?: () => Promise<{
    ok: true
    hasGroqKey: boolean
    hasOpenRouterKey: boolean
    hasVoiceKey: boolean
    preferredBackend: 'groq' | 'openrouter' | null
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
