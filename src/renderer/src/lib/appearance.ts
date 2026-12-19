export const SETTINGS_STORAGE_KEY = 'voxdev.settings'

/** Default ElevenLabs voice. Restart must not restore a HeyGen name. */
export const DEFAULT_ELEVENLABS_VOICE_ID = 'Ms9OTvWb99V6DwRHZn6q'

const LEGACY_VOICE_NAMES = new Set([
  'nadine',
  'tabitha',
  'bram',
  'gareth',
  'noelle',
  'meredith',
  'sabrina',
  'lucian',
  'weston',
  'vincent'
])

export function resolveAgentVoiceName(raw: unknown): string {
  const name = typeof raw === 'string' ? raw.trim() : ''
  if (!name || LEGACY_VOICE_NAMES.has(name.toLowerCase())) return DEFAULT_ELEVENLABS_VOICE_ID
  return name
}

export type AppTheme =
  | 'system'
  | 'voxdev-dark'
  | 'voxdev-dark-hc'
  | 'voxdev-light'
  | 'voxdev-light-hc'

export const THEME_OPTIONS: { id: AppTheme; label: string }[] = [
  { id: 'system', label: 'System' },
  { id: 'voxdev-dark', label: 'VOXDEV Dark' },
  { id: 'voxdev-dark-hc', label: 'VOXDEV Dark High Contrast' },
  { id: 'voxdev-light', label: 'VOXDEV Light' },
  { id: 'voxdev-light-hc', label: 'VOXDEV Light High Contrast' }
]

export const UI_FONT_OPTIONS = [
  { id: 'system', label: 'System', stack: 'var(--vox-font-ui-system)' },
  { id: 'segoe', label: 'Segoe UI', stack: '"Segoe UI", sans-serif' },
  { id: 'arial', label: 'Arial', stack: 'Arial, Helvetica, sans-serif' },
  { id: 'georgia', label: 'Georgia', stack: 'Georgia, "Times New Roman", serif' }
] as const

export const CODE_FONT_OPTIONS = [
  { id: 'system-mono', label: 'System Monospace', stack: 'ui-monospace, "Cascadia Mono", Consolas, monospace' },
  { id: 'consolas', label: 'Consolas', stack: 'Consolas, "Courier New", monospace' },
  { id: 'cascadia', label: 'Cascadia Mono', stack: '"Cascadia Mono", "Cascadia Code", Consolas, monospace' },
  { id: 'courier', label: 'Courier New', stack: '"Courier New", Courier, monospace' }
] as const

type Palette = Record<string, string>

const DARK: Palette = {
  '--vox-bg': '#141414',
  '--vox-sidebar': '#111111',
  '--vox-panel': '#1a1a1a',
  '--vox-elevated': '#1c1c1c',
  '--vox-text': '#e8e8e8',
  '--vox-text-muted': '#8d8d8d',
  '--vox-border': '#2a2a2a',
  '--vox-accent': '#2ec8f0',
  '--vox-titlebar': '#111111',
  '--vox-editor': '#1e1e1e',
  '--vox-terminal': '#121212'
}

const DARK_TINT: Palette = {
  '--vox-bg': '#102022',
  '--vox-sidebar': '#0c1a1c',
  '--vox-panel': '#132628',
  '--vox-elevated': '#163033',
  '--vox-text': '#e7f4f4',
  '--vox-text-muted': '#8eb0b0',
  '--vox-border': '#1d3c3f',
  '--vox-accent': '#2ec8f0',
  '--vox-titlebar': '#0c1a1c',
  '--vox-editor': '#122426',
  '--vox-terminal': '#0d1c1e'
}

const DARK_HC: Palette = {
  '--vox-bg': '#000000',
  '--vox-sidebar': '#000000',
  '--vox-panel': '#0a0a0a',
  '--vox-elevated': '#101010',
  '--vox-text': '#ffffff',
  '--vox-text-muted': '#d0d0d0',
  '--vox-border': '#8a8a8a',
  '--vox-accent': '#5ef0ff',
  '--vox-titlebar': '#000000',
  '--vox-editor': '#000000',
  '--vox-terminal': '#000000'
}

const DARK_HC_TINT: Palette = {
  '--vox-bg': '#001416',
  '--vox-sidebar': '#001012',
  '--vox-panel': '#062226',
  '--vox-elevated': '#0a2c30',
  '--vox-text': '#ffffff',
  '--vox-text-muted': '#c6eeee',
  '--vox-border': '#5ec8d0',
  '--vox-accent': '#5ef0ff',
  '--vox-titlebar': '#001012',
  '--vox-editor': '#00181a',
  '--vox-terminal': '#001214'
}

const LIGHT: Palette = {
  '--vox-bg': '#f4f4f5',
  '--vox-sidebar': '#e8e8ea',
  '--vox-panel': '#ffffff',
  '--vox-elevated': '#ffffff',
  '--vox-text': '#1c1c1c',
  '--vox-text-muted': '#5e5e5e',
  '--vox-border': '#d0d0d4',
  '--vox-accent': '#0891b2',
  '--vox-titlebar': '#ececee',
  '--vox-editor': '#ffffff',
  '--vox-terminal': '#f7f7f8'
}

const LIGHT_TINT: Palette = {
  '--vox-bg': '#e7f4f6',
  '--vox-sidebar': '#d7ebee',
  '--vox-panel': '#f4fbfc',
  '--vox-elevated': '#ffffff',
  '--vox-text': '#102226',
  '--vox-text-muted': '#3d646c',
  '--vox-border': '#b7d5da',
  '--vox-accent': '#0891b2',
  '--vox-titlebar': '#d7ebee',
  '--vox-editor': '#f7fdfd',
  '--vox-terminal': '#eef7f8'
}

const LIGHT_HC: Palette = {
  '--vox-bg': '#ffffff',
  '--vox-sidebar': '#ffffff',
  '--vox-panel': '#ffffff',
  '--vox-elevated': '#ffffff',
  '--vox-text': '#000000',
  '--vox-text-muted': '#1a1a1a',
  '--vox-border': '#000000',
  '--vox-accent': '#005f73',
  '--vox-titlebar': '#ffffff',
  '--vox-editor': '#ffffff',
  '--vox-terminal': '#ffffff'
}

const LIGHT_HC_TINT: Palette = {
  '--vox-bg': '#f3ffff',
  '--vox-sidebar': '#e5fafa',
  '--vox-panel': '#ffffff',
  '--vox-elevated': '#ffffff',
  '--vox-text': '#001417',
  '--vox-text-muted': '#003840',
  '--vox-border': '#003840',
  '--vox-accent': '#005f73',
  '--vox-titlebar': '#e5fafa',
  '--vox-editor': '#ffffff',
  '--vox-terminal': '#f3ffff'
}

const PALETTES: Record<string, Palette> = {
  'voxdev-dark': DARK,
  'voxdev-dark-tint': DARK_TINT,
  'voxdev-dark-hc': DARK_HC,
  'voxdev-dark-hc-tint': DARK_HC_TINT,
  'voxdev-light': LIGHT,
  'voxdev-light-tint': LIGHT_TINT,
  'voxdev-light-hc': LIGHT_HC,
  'voxdev-light-hc-tint': LIGHT_HC_TINT
}

export interface AppSettings {
  fontSize: number
  accent: string
  theme: AppTheme
  /** 0–360. Hue used when the background tint amount is above zero. */
  tintHue: number
  /** 0–100. Zero is a neutral background; 100 is a full wash of tintHue. */
  tintAmount: number
  backgroundTint: boolean
  reduceTransparency: boolean
  uiFont: (typeof UI_FONT_OPTIONS)[number]['id']
  codeFont: (typeof CODE_FONT_OPTIONS)[number]['id']
  codeFontSize: number
  fullWidthChat: boolean
  wrapCodeBlocks: boolean
  submitWithCtrlEnter: boolean
  newChatRuntime: 'Last Used' | 'Local' | 'Cloud Sandbox'
  newMessagesBehavior: 'Steer' | 'Queue' | 'Interrupt'
  queuedMessagesBehavior: 'Steer' | 'Queue' | 'Interrupt'
  usageSummary: 'Auto' | 'Always' | 'Never'
  microphone: string
  voiceChat: boolean
  voiceFeedbackSounds: boolean
  agentVoiceSpeed: '0.75x' | '1x' | '1.25x' | '1.5x' | '2x'
  agentVoiceName: string
  voiceLanguage: string
  dictationKeywords: string[]
  enabledModels: Record<string, boolean>
  ollamaBaseUrl: string
  geminiApiKey: string
  openRouterApiKey: string
  remoteControlEnabled: boolean
  allowMobileConnections: boolean
  sshAutoReconnect: boolean
  remotePort: string
  gitAutoFetch: boolean
  aiCommitMessages: boolean
  autoStageChanges: boolean
  defaultBranch: string
  codebaseIndexing: boolean
  tabAutocomplete: boolean
  inlineDiagnostics: boolean
  semanticSearch: boolean
  betaHinglishVoice: boolean
  betaTimeMachineUndo: boolean
  betaParallelAgents: boolean
  betaExperimentalUi: boolean
}

export const DEFAULT_SETTINGS: AppSettings = {
  fontSize: 13,
  accent: '#2ec8f0',
  theme: 'voxdev-dark-hc',
  tintHue: 192,
  tintAmount: 70,
  backgroundTint: true,
  reduceTransparency: false,
  uiFont: 'system',
  codeFont: 'system-mono',
  codeFontSize: 12,
  fullWidthChat: false,
  wrapCodeBlocks: false,
  submitWithCtrlEnter: false,
  newChatRuntime: 'Last Used',
  newMessagesBehavior: 'Steer',
  queuedMessagesBehavior: 'Steer',
  usageSummary: 'Auto',
  microphone: 'System Default',
  voiceChat: true,
  voiceFeedbackSounds: true,
  agentVoiceSpeed: '1x',
  agentVoiceName: DEFAULT_ELEVENLABS_VOICE_ID,
  voiceLanguage: 'Auto',
  dictationKeywords: ['submit'],
  enabledModels: {
    'Cursor Grok 4.6': true,
    'Composer 2.5': true,
    'Sonnet 4.5': true,
    'Gemini 2.5 Pro': false,
    'GPT-4.1': false
  },
  ollamaBaseUrl: 'http://localhost:11434',
  geminiApiKey: '',
  openRouterApiKey: '',
  remoteControlEnabled: false,
  allowMobileConnections: false,
  sshAutoReconnect: true,
  remotePort: '47821',
  gitAutoFetch: true,
  aiCommitMessages: true,
  autoStageChanges: false,
  defaultBranch: 'main',
  codebaseIndexing: true,
  tabAutocomplete: true,
  inlineDiagnostics: true,
  semanticSearch: true,
  betaHinglishVoice: false,
  betaTimeMachineUndo: true,
  betaParallelAgents: false,
  betaExperimentalUi: false
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, n))
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const raw = hex.replace('#', '')
  const full = raw.length === 3 ? raw.split('').map((part) => part + part).join('') : raw
  const n = Number.parseInt(full, 16)
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 }
}

function rgbToHex(r: number, g: number, b: number): string {
  const byte = (channel: number): string =>
    Math.max(0, Math.min(255, Math.round(channel))).toString(16).padStart(2, '0')
  return `#${byte(r)}${byte(g)}${byte(b)}`
}

function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const l = (max + min) / 2
  const d = max - min
  if (d === 0) return { h: 0, s: 0, l }
  const s = d / (1 - Math.abs(2 * l - 1))
  let h = 0
  if (max === rn) h = ((gn - bn) / d) % 6
  else if (max === gn) h = (bn - rn) / d + 2
  else h = (rn - gn) / d + 4
  h *= 60
  if (h < 0) h += 360
  return { h, s, l }
}

function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360
  const c = (1 - Math.abs(2 * l - 1)) * s
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1))
  const m = l - c / 2
  let r = 0
  let g = 0
  let b = 0
  if (hue < 60) [r, g, b] = [c, x, 0]
  else if (hue < 120) [r, g, b] = [x, c, 0]
  else if (hue < 180) [r, g, b] = [0, c, x]
  else if (hue < 240) [r, g, b] = [0, x, c]
  else if (hue < 300) [r, g, b] = [x, 0, c]
  else [r, g, b] = [c, 0, x]
  return rgbToHex((r + m) * 255, (g + m) * 255, (b + m) * 255)
}

function accentFromHue(hue: number, light: boolean): string {
  return hslToHex(hue, light ? 0.72 : 0.78, light ? 0.36 : 0.56)
}

/** Shift a surface or text color toward `hue` without throwing away its lightness. */
function shiftTowardHue(hex: string, hue: number, amount: number, maxSat: number, lift: boolean): string {
  const { r, g, b } = hexToRgb(hex)
  const { s, l } = rgbToHsl(r, g, b)
  const nextS = Math.min(1, s + (maxSat - s) * amount)
  let nextL = l
  if (lift && l < 0.22) nextL = l + (0.22 - l) * amount * 0.55
  else if (lift && l > 0.9) nextL = l - (l - 0.86) * amount * 0.45
  return hslToHex(hue, nextS, Math.min(1, Math.max(0, nextL)))
}

function tintPalette(base: Palette, hue: number, amount: number, light: boolean): Palette {
  const next: Palette = { ...base, '--vox-accent': accentFromHue(hue, light) }
  const surfaceSat = light ? 0.46 : 0.55
  const textSat = light ? 0.12 : 0.16
  for (const key of Object.keys(base)) {
    if (key === '--vox-accent') continue
    const isText = key === '--vox-text' || key === '--vox-text-muted'
    next[key] = shiftTowardHue(base[key], hue, amount, isText ? textSat : surfaceSat, !isText)
  }
  return next
}

export function systemPrefersDark(): boolean {
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

export function resolveTheme(theme: AppTheme): Exclude<AppTheme, 'system'> {
  if (theme === 'system') return systemPrefersDark() ? 'voxdev-dark' : 'voxdev-light'
  return theme
}

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY)
    if (!raw) return { ...DEFAULT_SETTINGS }
    const parsed = JSON.parse(raw) as Partial<AppSettings>
    const tintAmount = clampNumber(
      parsed.tintAmount,
      0,
      100,
      parsed.backgroundTint === false ? 0 : DEFAULT_SETTINGS.tintAmount
    )
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      tintHue: clampNumber(parsed.tintHue, 0, 360, DEFAULT_SETTINGS.tintHue),
      tintAmount,
      backgroundTint: tintAmount > 0,
      geminiApiKey: '',
      openRouterApiKey: '',
      voiceChat: parsed.voiceChat === false ? false : true,
      agentVoiceName: resolveAgentVoiceName(parsed.agentVoiceName),
      enabledModels: { ...DEFAULT_SETTINGS.enabledModels, ...parsed.enabledModels }
    }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

export function saveSettings(settings: AppSettings): void {
  const { geminiApiKey: _g, openRouterApiKey: _o, ...rest } = settings
  localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(rest))
}

export function applyAppearance(settings: AppSettings): void {
  const root = document.documentElement
  const theme = resolveTheme(settings.theme)
  const hue = clampNumber(settings.tintHue, 0, 360, DEFAULT_SETTINGS.tintHue)
  const amount = clampNumber(
    settings.tintAmount,
    0,
    100,
    settings.backgroundTint ? DEFAULT_SETTINGS.tintAmount : 0
  )
  const base = PALETTES[theme] ?? DARK
  const palette = amount > 0 ? tintPalette(base, hue, amount / 100, theme.includes('light')) : base
  for (const [name, value] of Object.entries(palette)) {
    root.style.setProperty(name, value)
  }
  if (amount <= 0 && settings.accent) root.style.setProperty('--vox-accent', settings.accent)
  const ui =
    UI_FONT_OPTIONS.find((item) => item.id === settings.uiFont)?.stack ?? UI_FONT_OPTIONS[0].stack
  const code =
    CODE_FONT_OPTIONS.find((item) => item.id === settings.codeFont)?.stack ??
    CODE_FONT_OPTIONS[0].stack
  root.style.setProperty('--vox-font-ui', ui)
  root.style.setProperty('--vox-font-code', code)
  root.style.setProperty('--vox-code-font-size', `${settings.codeFontSize}px`)
  root.style.setProperty('--vox-font-size', `${settings.fontSize}px`)
  root.dataset.theme = theme
  root.dataset.tint = amount > 0 ? 'on' : 'off'
  root.dataset.reduceTransparency = settings.reduceTransparency ? 'on' : 'off'
  root.dataset.fullWidthChat = settings.fullWidthChat ? 'on' : 'off'
  root.dataset.wrapCode = settings.wrapCodeBlocks ? 'on' : 'off'
  root.style.colorScheme = theme.includes('light') ? 'light' : 'dark'
  window.dispatchEvent(new CustomEvent('vox-appearance'))
}
