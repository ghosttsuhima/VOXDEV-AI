/** Settings shared by the renderer and the main process. */

export type RunMode = 'ask' | 'allowlist' | 'everything'
export type ReadAccess = 'system' | 'workspace'
export type WindowRestoration = 'default' | 'agent' | 'last'
export type QueueMode = 'queue' | 'stop-and-send'
export type ReduceMotion = 'system' | 'on' | 'off'
export type ToolDensity = 'compact' | 'detailed' | 'grouped'
export type UsageSummary = 'auto' | 'always' | 'never'
export type DefaultMode = 'agent' | 'plan' | 'debug' | 'multitask' | 'ask' | 'last'

export type UserRule = { id: string; text: string; enabled: boolean }

/** Preferences the main process enforces. Defaults keep VOXDEV's original behavior. */
export interface BackendPrefs {
  webSearch: boolean
  webFetch: boolean
  fetchAllowlist: string[]
  codebaseContext: boolean
  runMode: RunMode
  commandAllowlist: string[]
  commandDenylist: string[]
  fileDeletionProtection: boolean
  externalFileProtection: boolean
  readAccess: ReadAccess
  readAllowlist: string[]
  commandTimeoutMin: number
  autoApplyEdits: boolean
  autoFormatEdits: boolean
  disabledAgents: string[]
  codingModel: string
  modelFallback: boolean
  monthlyLimit: number
  userRules: UserRule[]
  projectRules: boolean
  thirdPartyConfigs: boolean
  commitAttribution: boolean
  branchPrefix: string
  blockForcePush: boolean
  ignorePatterns: string[]
  respectIgnoreFile: boolean
  hierarchicalIgnore: boolean
  searchFileLimit: number
  maxToolRounds: number
  voiceChat: boolean
  wakeWord: boolean
  voiceSpeed: number
  voiceLanguage: string
  trayIcon: boolean
  windowRestoration: WindowRestoration
  editorAutoSave: boolean
  editorWordWrap: boolean
  editorMinimap: boolean
  editorTabSize: number
  editorLineNumbers: 'on' | 'off' | 'relative'
  editorFormatOnSave: boolean
  editorCursorStyle: 'line' | 'block' | 'underline'
  editorRenderWhitespace: 'none' | 'selection' | 'all'
  editorStickyScroll: boolean
  codeFontSize: number
  codeFontStack: string
  editorTheme: string
}

export const DEFAULT_BACKEND_PREFS: BackendPrefs = {
  webSearch: true,
  webFetch: true,
  fetchAllowlist: [],
  codebaseContext: true,
  runMode: 'ask',
  commandAllowlist: ['git status', 'git diff', 'git log', 'dir', 'ls'],
  commandDenylist: [],
  fileDeletionProtection: false,
  externalFileProtection: false,
  readAccess: 'system',
  readAllowlist: [],
  commandTimeoutMin: 10,
  autoApplyEdits: false,
  autoFormatEdits: false,
  disabledAgents: [],
  codingModel: '',
  modelFallback: true,
  monthlyLimit: 0,
  userRules: [],
  projectRules: true,
  thirdPartyConfigs: false,
  commitAttribution: false,
  branchPrefix: '',
  blockForcePush: false,
  ignorePatterns: [],
  respectIgnoreFile: true,
  hierarchicalIgnore: false,
  searchFileLimit: 400,
  maxToolRounds: 100,
  voiceChat: true,
  wakeWord: true,
  voiceSpeed: 1,
  voiceLanguage: 'Auto',
  trayIcon: false,
  windowRestoration: 'default',
  editorAutoSave: false,
  editorWordWrap: false,
  editorMinimap: false,
  editorTabSize: 4,
  editorLineNumbers: 'on',
  editorFormatOnSave: false,
  editorCursorStyle: 'line',
  editorRenderWhitespace: 'selection',
  editorStickyScroll: true,
  codeFontSize: 12,
  codeFontStack: '',
  editorTheme: ''
}

const ENUMS: Partial<Record<keyof BackendPrefs, readonly string[]>> = {
  runMode: ['ask', 'allowlist', 'everything'],
  readAccess: ['system', 'workspace'],
  windowRestoration: ['default', 'agent', 'last'],
  editorLineNumbers: ['on', 'off', 'relative'],
  editorCursorStyle: ['line', 'block', 'underline'],
  editorRenderWhitespace: ['none', 'selection', 'all']
}

const RANGES: Partial<Record<keyof BackendPrefs, [number, number]>> = {
  commandTimeoutMin: [1, 60],
  monthlyLimit: [0, 1000000],
  searchFileLimit: [50, 5000],
  maxToolRounds: [5, 200],
  voiceSpeed: [0.7, 1.2],
  editorTabSize: [1, 8],
  codeFontSize: [8, 32]
}

export function clampPref(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === 'number' ? value : Number.NaN
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, n))
}

export function cleanList(value: unknown, fallback: string[] = []): string[] {
  if (!Array.isArray(value)) return [...fallback]
  const out: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') continue
    const text = item.trim().slice(0, 300)
    if (text && !out.includes(text)) out.push(text)
    if (out.length >= 200) break
  }
  return out
}

function cleanRules(value: unknown): UserRule[] {
  if (!Array.isArray(value)) return []
  return value
    .filter((row): row is UserRule => !!row && typeof row === 'object' && typeof row.text === 'string')
    .slice(0, 50)
    .map((row, index) => ({
      id: typeof row.id === 'string' && row.id ? row.id : `rule-${index}`,
      text: row.text.slice(0, 4000),
      enabled: row.enabled !== false
    }))
}

export function sanitizeBranchPrefix(value: string): string {
  return value.replace(/[^A-Za-z0-9._/-]/g, '').replace(/^[/.-]+/, '').slice(0, 40)
}

/** Copy known keys with valid types. Anything else falls back to the default. */
export function normalizeBackendPrefs(raw: unknown): BackendPrefs {
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const out = { ...DEFAULT_BACKEND_PREFS } as unknown as Record<string, unknown>
  for (const key of Object.keys(DEFAULT_BACKEND_PREFS) as (keyof BackendPrefs)[]) {
    const fallback = DEFAULT_BACKEND_PREFS[key]
    const value = source[key]
    if (key === 'userRules') out[key] = cleanRules(value)
    else if (Array.isArray(fallback)) out[key] = cleanList(value, fallback as string[])
    else if (typeof fallback === 'boolean') out[key] = typeof value === 'boolean' ? value : fallback
    else if (typeof fallback === 'number') {
      const [min, max] = RANGES[key] ?? [0, Number.MAX_SAFE_INTEGER]
      out[key] = clampPref(value, min, max, fallback)
    } else {
      const allowed = ENUMS[key]
      const text = typeof value === 'string' ? value.slice(0, 300) : (fallback as string)
      out[key] = allowed && !allowed.includes(text) ? fallback : text
    }
  }
  const prefs = out as unknown as BackendPrefs
  prefs.branchPrefix = sanitizeBranchPrefix(prefs.branchPrefix)
  return prefs
}

export const VOICE_LANGUAGES: { id: string; code: string }[] = [
  { id: 'Auto', code: '' },
  { id: 'English', code: 'en' },
  { id: 'Hindi', code: 'hi' },
  { id: 'Spanish', code: 'es' },
  { id: 'French', code: 'fr' },
  { id: 'German', code: 'de' },
  { id: 'Italian', code: 'it' },
  { id: 'Portuguese', code: 'pt' },
  { id: 'Japanese', code: 'ja' },
  { id: 'Tamil', code: 'ta' }
]

export function voiceLanguageCode(language?: string): string | undefined {
  const raw = (language || '').trim().toLowerCase()
  if (!raw || raw === 'auto') return undefined
  const known = VOICE_LANGUAGES.find((item) => item.id.toLowerCase() === raw)
  if (known) return known.code || undefined
  return /^[a-z]{2}(-[a-z]{2})?$/.test(raw) ? raw.slice(0, 2) : undefined
}

export type ToolCallTrace = { name: string; target: string; output: string; ok: boolean }

export type ToolApprovalRequest = {
  id: string
  kind: 'command' | 'delete' | 'write' | 'fetch'
  title: string
  detail: string
  canAlwaysAllow: boolean
  /** Entry added to the allowlist when the user picks "Always allow". */
  remember?: string
}

export type ToolApprovalDecision = 'allow' | 'always' | 'deny'

export type UsageStats = {
  month: string
  requests: number
  failed: number
  totalMs: number
  byModel: Record<string, number>
  byDay: Record<string, number>
}

export const REQUIRED_DOMAINS: { host: string; label: string }[] = [
  { host: 'api.groq.com', label: 'Groq' },
  { host: 'generativelanguage.googleapis.com', label: 'Google Gemini' },
  { host: 'openrouter.ai', label: 'OpenRouter' },
  { host: 'api.elevenlabs.io', label: 'ElevenLabs' },
  { host: 'google.serper.dev', label: 'Serper' },
  { host: 'github.com', label: 'GitHub' },
  { host: 'open-vsx.org', label: 'Open VSX' }
]

export type DiagnosticResult = { host: string; label: string; ok: boolean; ms: number; detail: string }

export type CodebaseStats = { root: string; files: number; ignored: number; bytes: number; truncated: boolean }

export type GitInfo = {
  installed: boolean
  version: string
  isRepo: boolean
  root: string
  branch: string
  remote: string
  changes: string[]
}

export type RuleFile = { name: string; path: string; text: string }

export type VoiceOption = { id: string; name: string }

export type ImportedEditorSettings = Partial<BackendPrefs> & { codeFontFamily?: string }

export interface SettingsApi {
  sync: (prefs: BackendPrefs) => Promise<void>
  notify: (payload: { title: string; body: string; force?: boolean }) => Promise<boolean>
  setZoom: (factor: number) => void
  copyText: (text: string) => Promise<void>
  openExternal: (url: string) => Promise<boolean>
  openDocs: () => Promise<boolean>
  revealPath: (path: string) => Promise<void>
  usage: () => Promise<UsageStats>
  resetUsage: () => Promise<UsageStats>
  diagnostics: () => Promise<DiagnosticResult[]>
  codebaseStats: (root?: string) => Promise<CodebaseStats>
  createIgnoreFile: (root?: string) => Promise<{ ok: boolean; path?: string; error?: string }>
  gitInfo: (root?: string) => Promise<GitInfo>
  builtinRules: () => Promise<RuleFile[]>
  projectRuleFiles: (root?: string) => Promise<RuleFile[]>
  voices: () => Promise<VoiceOption[]>
  addModel: (payload: {
    model: string
    provider: 'groq' | 'google' | 'openrouter' | 'nvidia'
  }) => Promise<{ ok: boolean; error?: string }>
  exportSettings: (json: string) => Promise<{ ok: boolean; path?: string; error?: string }>
  importSettings: () => Promise<{ ok: boolean; json?: string; error?: string }>
  pickSound: () => Promise<{ ok: boolean; name?: string; dataUrl?: string; error?: string }>
  importVscode: () => Promise<{ ok: boolean; settings?: ImportedEditorSettings; error?: string }>
  onToolApproval: (handler: (request: ToolApprovalRequest) => void) => () => void
  onToolApprovalDone: (handler: (payload: { id: string }) => void) => () => void
  answerToolApproval: (payload: { id: string; decision: ToolApprovalDecision }) => Promise<boolean>
  onOpenSettings: (handler: (payload: { tab?: string }) => void) => () => void
}
