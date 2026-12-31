import type { SettingsApi, ToolCallTrace } from '../../../shared/appPrefs'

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
  provider: 'groq' | 'google' | 'openrouter' | 'nvidia'
  model?: string
}

export type VoiceSettings = {
  enabled: boolean
  voiceId: string
  model: string
}

export type AiSettingsSnapshot = {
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
  teamAgents?: Array<{
    name: string
    provider: 'groq' | 'google' | 'openrouter' | 'nvidia'
    model: string
    role: string
  }>
}

export interface ElectronAPI {
  settings?: SettingsApi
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

  aiSettingsGet?: () => Promise<AiSettingsSnapshot>
  aiSettingsRegisterProject?: (payload: { folderPath: string }) => Promise<AiSettingsSnapshot>
  aiSettingsSetProvider?: (payload: {
    provider: 'groq' | 'google' | 'openrouter' | 'nvidia'
    agentId?: string
  }) => Promise<AiSettingsSnapshot>
  aiSettingsSetKey?: (payload: {
    key: string
    provider?: 'groq' | 'google' | 'openrouter' | 'nvidia'
    agentLabel?: string
    agentId?: string
  }) => Promise<{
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
  }>
  aiSettingsSetAgentLabel?: (payload: {
    provider?: 'groq' | 'google' | 'openrouter' | 'nvidia'
    agentLabel?: string
    agentId?: string
  }) => Promise<AiSettingsSnapshot & { ok: boolean; error?: string }>
  aiSettingsRemoveAgent?: (payload: {
    agentId: string
  }) => Promise<AiSettingsSnapshot & { ok: boolean; error?: string }>
  aiSettingsClearKey?: (payload?: {
    provider?: 'groq' | 'google' | 'openrouter' | 'nvidia'
  }) => Promise<{
    ok: boolean
    hasGroqKey?: boolean
    hasGoogleKey?: boolean
    hasOpenRouterKey?: boolean
    hasNvidiaKey?: boolean
    agentLabels?: { groq: string; google: string; openrouter: string; nvidia: string }
    agents?: SavedAgent[]
    error?: string
  }>
  aiSettingsSetModel?: (payload: { model: string }) => Promise<AiSettingsSnapshot>
  aiSettingsSetVoiceKey?: (payload: {
    key: string
  }) => Promise<AiSettingsSnapshot & { ok: boolean; error?: string }>
  aiSettingsClearVoiceKey?: () => Promise<AiSettingsSnapshot & { ok: boolean; error?: string }>
  aiSettingsSetSerperKey?: (payload: {
    key: string
  }) => Promise<AiSettingsSnapshot & { ok: boolean; error?: string }>
  aiSettingsClearSerperKey?: () => Promise<AiSettingsSnapshot & { ok: boolean; error?: string }>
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
      provider: 'groq' | 'google' | 'openrouter' | 'nvidia'
      source: 'api' | 'fallback'
    }>
    hasGroqKey: boolean
    hasGoogleKey: boolean
    hasOpenRouterKey: boolean
    hasNvidiaKey: boolean
    errors: Partial<Record<'groq' | 'google' | 'openrouter' | 'nvidia', string>>
  }>
  aiApplyWrite?: (payload: {
    workspaceRoot: string
    path: string
    content: string
  }) => Promise<{ ok: true } | { ok: false; error: string }>
  aiAsk?: (payload: {
    question: string
    file?: { name: string; path?: string; content: string; version?: number } | null
    model?: string
    provider?: 'groq' | 'google' | 'openrouter' | 'nvidia'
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
        switchedFrom?: { name: string; provider: 'groq' | 'google' | 'openrouter' | 'nvidia' }
        switchedTo?: { id: string; name: string; provider: 'groq' | 'google' | 'openrouter' | 'nvidia' }
        approval?: { id: string; path: string; summary: string }
        download?: { folderName: string; folderPath: string; zipPath: string }
        preview?: { url: string; folderName: string; folderPath: string }
        code?: string
        tools?: ToolCallTrace[]
      }
    | { ok: false; error: string }
  >
  aiApproveTask?: (payload: { id: string }) => Promise<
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
        tools?: ToolCallTrace[]
      }
    | { ok: false; error: string }
  >
  aiDownloadProject?: (payload: {
    zipPath: string
    folderName: string
  }) => Promise<{ ok: true; path: string } | { ok: false; error: string }>
  aiRejectTask?: (payload: { id: string }) => Promise<{ ok: true; text: string } | { ok: false; error: string }>
  aiClearHistory?: () => Promise<{ ok: boolean }>
  aiStt?: (payload: {
    audioBase64: string
    format?: string
    language?: string
  }) => Promise<
    | {
        ok: true
        text: string
        backend: 'elevenlabs'
        model: string
        providerLabel: string
      }
    | { ok: false; error: string; status?: number; backend?: 'elevenlabs' }
  >
  aiSttStatus?: () => Promise<{
    ok: true
    hasGroqKey: boolean
    hasOpenRouterKey: boolean
    hasVoiceKey: boolean
    preferredBackend: 'elevenlabs' | null
  }>
  aiSts?: (payload: {
    audioBase64: string
    format?: string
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
  speakWithElevenLabs?: (payload: { text: string; voiceId?: string }) => Promise<Uint8Array>
  wakeStatus?: () => Promise<{ ok: boolean; engine: 'windows' | 'none' }>
  wakePause?: () => Promise<{ ok: boolean }>
  wakeResume?: () => Promise<{ ok: boolean }>
  wakeStopListen?: () => Promise<{ ok: boolean }>
  wakeWakeListen?: () => Promise<{ ok: boolean }>
  onWakeHeard?: (handler: (payload: { phrase: string }) => void) => () => void
  onWakeCandidate?: (handler: (payload: { phrase: string; wavBase64: string }) => void) => () => void
  reportWakeConfirm?: (payload: {
    phrase: string
    ok: boolean
    score: number
    ms?: number
    error?: string
  }) => void
  onStopHeard?: (handler: (payload: { phrase: string }) => void) => () => void
  aiAbort?: () => Promise<{ ok: boolean }>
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
