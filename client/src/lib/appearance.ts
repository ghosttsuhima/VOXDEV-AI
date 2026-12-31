import {
  clampPref,
  cleanList,
  DEFAULT_BACKEND_PREFS,
  normalizeBackendPrefs,
  type BackendPrefs,
  type DefaultMode,
  type QueueMode,
  type ReduceMotion,
  type ToolDensity,
  type UsageSummary
} from '../../../shared/appPrefs'

export const SETTINGS_STORAGE_KEY = 'voxdev.settings'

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
  { id: 'georgia', label: 'Georgia', stack: 'Georgia, "Times New Roman", serif' },
  { id: 'verdana', label: 'Verdana', stack: 'Verdana, Geneva, sans-serif' },
  { id: 'tahoma', label: 'Tahoma', stack: 'Tahoma, Geneva, sans-serif' },
  { id: 'trebuchet', label: 'Trebuchet MS', stack: '"Trebuchet MS", sans-serif' }
] as const

export const CODE_FONT_OPTIONS = [
  { id: 'system-mono', label: 'System Monospace', stack: 'ui-monospace, "Cascadia Mono", Consolas, monospace' },
  { id: 'consolas', label: 'Consolas', stack: 'Consolas, "Courier New", monospace' },
  { id: 'cascadia', label: 'Cascadia Mono', stack: '"Cascadia Mono", "Cascadia Code", Consolas, monospace' },
  { id: 'courier', label: 'Courier New', stack: '"Courier New", Courier, monospace' },
  { id: 'lucida', label: 'Lucida Console', stack: '"Lucida Console", Monaco, monospace' }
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

export type FixedTheme = Exclude<AppTheme, 'system'>

export const CHAT_WIDTH_FULL = 2000
export const CHAT_WIDTH_DEFAULT = 820

interface UiSettings {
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
  fullWidthChat: boolean
  wrapCodeBlocks: boolean
  voiceFeedbackSounds: boolean
  agentVoiceName: string
  lightTheme: FixedTheme
  darkTheme: FixedTheme
  followHighContrast: boolean
  highContrastLightTheme: FixedTheme
  highContrastDarkTheme: FixedTheme
  customUiFont: string
  customCodeFont: string
  chatWidth: number
  toolDensity: ToolDensity
  themedDiffs: boolean
  reduceMotion: ReduceMotion
  hideEmail: boolean
  statusBar: boolean
  homeStatusBar: boolean
  reviewControls: 'top' | 'bottom'
  showTips: boolean
  systemNotifications: boolean
  warningNotifications: boolean
  completionSound: boolean
  completionSoundName: string
  completionSoundData: string
  dismissedDialogs: string[]
  shortcuts: Record<string, string>
  usageSummary: UsageSummary
  chatTextScale: number
  queueMode: QueueMode
  defaultMode: DefaultMode
  ctrlEnterToSend: boolean
  voiceSubmitKeywords: string[]
  inlinePreview: boolean
  clickableLinks: boolean
  showWorkedTime: boolean
  showResponseActions: boolean
  confetti: boolean
}

export type AppSettings = UiSettings & BackendPrefs

export const DEFAULT_SETTINGS: AppSettings = {
  ...DEFAULT_BACKEND_PREFS,
  lightTheme: 'voxdev-light',
  darkTheme: 'voxdev-dark',
  followHighContrast: false,
  highContrastLightTheme: 'voxdev-light-hc',
  highContrastDarkTheme: 'voxdev-dark-hc',
  customUiFont: '',
  customCodeFont: '',
  chatWidth: CHAT_WIDTH_DEFAULT,
  toolDensity: 'compact',
  themedDiffs: true,
  reduceMotion: 'system',
  hideEmail: false,
  statusBar: true,
  homeStatusBar: false,
  reviewControls: 'bottom',
  showTips: true,
  systemNotifications: true,
  warningNotifications: true,
  completionSound: false,
  completionSoundName: '',
  completionSoundData: '',
  dismissedDialogs: [],
  shortcuts: {},
  usageSummary: 'auto',
  chatTextScale: 1,
  queueMode: 'queue',
  defaultMode: 'agent',
  ctrlEnterToSend: false,
  voiceSubmitKeywords: [],
  inlinePreview: true,
  clickableLinks: true,
  showWorkedTime: true,
  showResponseActions: true,
  confetti: false,
  fontSize: 13,
  accent: '#2ec8f0',
  theme: 'voxdev-dark-hc',
  tintHue: 192,
  tintAmount: 70,
  backgroundTint: true,
  reduceTransparency: false,
  uiFont: 'system',
  codeFont: 'system-mono',
  fullWidthChat: false,
  wrapCodeBlocks: false,
  voiceFeedbackSounds: true,
  agentVoiceName: 'Ms9OTvWb99V6DwRHZn6q'
}

const FIXED_THEMES = THEME_OPTIONS.map((item) => item.id).filter((id) => id !== 'system')

const UI_ENUMS: Partial<Record<keyof UiSettings, readonly string[]>> = {
  theme: ['system', ...FIXED_THEMES],
  lightTheme: FIXED_THEMES,
  darkTheme: FIXED_THEMES,
  highContrastLightTheme: FIXED_THEMES,
  highContrastDarkTheme: FIXED_THEMES,
  uiFont: UI_FONT_OPTIONS.map((item) => item.id),
  codeFont: CODE_FONT_OPTIONS.map((item) => item.id),
  toolDensity: ['compact', 'detailed', 'grouped'],
  reduceMotion: ['system', 'on', 'off'],
  reviewControls: ['top', 'bottom'],
  usageSummary: ['auto', 'always', 'never'],
  queueMode: ['queue', 'stop-and-send'],
  defaultMode: ['agent', 'plan', 'debug', 'multitask', 'ask', 'last']
}

const UI_RANGES: Partial<Record<keyof UiSettings, [number, number]>> = {
  fontSize: [11, 18],
  tintHue: [0, 360],
  tintAmount: [0, 100],
  chatWidth: [560, CHAT_WIDTH_FULL],
  chatTextScale: [0.85, 1.3]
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

export function resolveTheme(theme: AppTheme): FixedTheme {
  if (theme === 'system') return systemPrefersDark() ? 'voxdev-dark' : 'voxdev-light'
  return theme
}

export function systemPrefersHighContrast(): boolean {
  return window.matchMedia('(prefers-contrast: more), (forced-colors: active)').matches
}

/** The theme on screen after system color scheme and high contrast are applied. */
export function activeTheme(settings: AppSettings): FixedTheme {
  const dark = systemPrefersDark()
  const base =
    settings.theme === 'system' ? (dark ? settings.darkTheme : settings.lightTheme) : settings.theme
  if (!settings.followHighContrast || !systemPrefersHighContrast()) return base
  const wantDark = settings.theme === 'system' ? dark : !base.includes('light')
  return wantDark ? settings.highContrastDarkTheme : settings.highContrastLightTheme
}

export function motionReduced(settings: AppSettings): boolean {
  if (settings.reduceMotion !== 'system') return settings.reduceMotion === 'on'
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function cleanFontName(value: string): string {
  return value.replace(/[^\w\s,'"\-.]/g, '').trim().slice(0, 120)
}

function customStack(value: string, fallback: string): string {
  const names = cleanFontName(value)
    .split(',')
    .map((part) => part.replace(/['"]/g, '').trim())
    .filter(Boolean)
    .map((part) => (/^(serif|sans-serif|monospace|system-ui)$/i.test(part) ? part : `"${part}"`))
  return names.length ? `${names.join(', ')}, ${fallback}` : fallback
}

export function uiFontStack(settings: AppSettings): string {
  const base =
    UI_FONT_OPTIONS.find((item) => item.id === settings.uiFont)?.stack ?? UI_FONT_OPTIONS[0].stack
  return settings.customUiFont ? customStack(settings.customUiFont, base) : base
}

export function codeFontStack(settings: AppSettings): string {
  const base =
    CODE_FONT_OPTIONS.find((item) => item.id === settings.codeFont)?.stack ??
    CODE_FONT_OPTIONS[0].stack
  return settings.customCodeFont ? customStack(settings.customCodeFont, base) : base
}

/** Keep the values the main process needs in step with the UI choices. */
function derive(settings: AppSettings): AppSettings {
  const customCode = settings.customCodeFont !== '' || settings.codeFont !== 'system-mono'
  return {
    ...settings,
    backgroundTint: settings.tintAmount > 0,
    fullWidthChat: settings.chatWidth >= CHAT_WIDTH_FULL,
    codeFontStack: customCode ? codeFontStack(settings) : '',
    editorTheme: activeTheme(settings)
  }
}

/** Validate stored or imported settings. Unknown or invalid values fall back to defaults. */
export function normalizeSettings(raw: unknown): AppSettings {
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const out = { ...DEFAULT_SETTINGS, ...normalizeBackendPrefs(source) } as unknown as Record<
    string,
    unknown
  >
  for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof AppSettings)[]) {
    if (key in DEFAULT_BACKEND_PREFS) continue
    const uiKey = key as keyof UiSettings
    const fallback = DEFAULT_SETTINGS[uiKey]
    const value = source[key]
    if (uiKey === 'shortcuts') {
      const map: Record<string, string> = {}
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        for (const [id, combo] of Object.entries(value)) {
          if (typeof combo === 'string' && combo.length <= 40) map[id] = combo
        }
      }
      out[key] = map
    } else if (Array.isArray(fallback)) out[key] = cleanList(value, fallback)
    else if (typeof fallback === 'boolean') out[key] = typeof value === 'boolean' ? value : fallback
    else if (typeof fallback === 'number') {
      const [min, max] = UI_RANGES[uiKey] ?? [0, 1000]
      out[key] = clampPref(value, min, max, fallback)
    } else {
      const allowed = UI_ENUMS[uiKey]
      const limit = uiKey === 'completionSoundData' ? 1_500_000 : 300
      const text = typeof value === 'string' ? value.slice(0, limit) : (fallback as string)
      out[key] = allowed && !allowed.includes(text) ? fallback : text
    }
  }
  const next = out as unknown as AppSettings
  if (source.tintAmount === undefined && source.backgroundTint === false) next.tintAmount = 0
  if (source.chatWidth === undefined && source.fullWidthChat === true) {
    next.chatWidth = CHAT_WIDTH_FULL
  }
  if (!/^#[0-9a-f]{6}$/i.test(next.accent)) next.accent = DEFAULT_SETTINGS.accent
  if (!/^data:audio\//.test(next.completionSoundData)) {
    next.completionSoundData = ''
    next.completionSoundName = ''
  }
  next.customUiFont = cleanFontName(next.customUiFont)
  next.customCodeFont = cleanFontName(next.customCodeFont)
  return derive(next)
}

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY)
    return normalizeSettings(raw ? JSON.parse(raw) : {})
  } catch {
    return normalizeSettings({})
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings))
  } catch {
    /* storage is full or unavailable */
  }
}

/* ---------- shared store ---------- */

let current: AppSettings | null = null
const listeners = new Set<() => void>()

export function getSettings(): AppSettings {
  if (!current) current = loadSettings()
  return current
}

function publish(next: AppSettings): void {
  current = next
  applyAppearance(next)
  for (const listener of listeners) listener()
}

export function setSettings(next: AppSettings): void {
  const clean = normalizeSettings(next)
  saveSettings(clean)
  publish(clean)
}

export function updateSettings(patch: Partial<AppSettings>): void {
  setSettings({ ...getSettings(), ...patch })
}

export function subscribeSettings(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Apply saved settings and follow changes from other windows and the OS. */
export function startSettingsSync(): () => void {
  applyAppearance(getSettings())
  const onStorage = (event: StorageEvent): void => {
    if (event.key === SETTINGS_STORAGE_KEY) publish(loadSettings())
  }
  const onSystem = (): void => publish(derive(getSettings()))
  const queries = [
    '(prefers-color-scheme: dark)',
    '(prefers-contrast: more)',
    '(forced-colors: active)',
    '(prefers-reduced-motion: reduce)'
  ].map((query) => window.matchMedia(query))
  window.addEventListener('storage', onStorage)
  for (const query of queries) query.addEventListener('change', onSystem)
  return () => {
    window.removeEventListener('storage', onStorage)
    for (const query of queries) query.removeEventListener('change', onSystem)
  }
}

let syncedPrefs = ''
let windowZoom = 1

function applyZoom(settings: AppSettings): void {
  const factor = Math.round((settings.fontSize / DEFAULT_SETTINGS.fontSize) * windowZoom * 1000) / 1000
  const api = window.electronAPI?.settings
  if (api) api.setZoom(factor)
  else document.documentElement.style.setProperty('zoom', factor === 1 ? '' : String(factor))
}

/** Per-window zoom from View > Zoom In / Out, on top of UI Font Size. */
export function setWindowZoom(percent: number): void {
  windowZoom = percent / 100
  applyZoom(getSettings())
}

export function applyAppearance(settings: AppSettings): void {
  const root = document.documentElement
  const theme = activeTheme(settings)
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
  if (amount <= 0 && settings.accent && settings.accent !== DEFAULT_SETTINGS.accent) {
    root.style.setProperty('--vox-accent', settings.accent)
  }
  root.style.setProperty('--vox-font-ui', uiFontStack(settings))
  root.style.setProperty('--vox-font-code', codeFontStack(settings))
  root.style.setProperty('--vox-code-font-size', `${settings.codeFontSize}px`)
  root.style.setProperty('--vox-chat-scale', String(settings.chatTextScale))
  root.dataset.chatScale = settings.chatTextScale === 1 ? 'default' : 'custom'
  root.style.setProperty('--vox-chat-width', `${settings.chatWidth}px`)
  root.dataset.theme = theme
  root.dataset.tint = amount > 0 ? 'on' : 'off'
  root.dataset.reduceTransparency = settings.reduceTransparency ? 'on' : 'off'
  root.dataset.fullWidthChat = settings.fullWidthChat ? 'on' : 'off'
  root.dataset.chatWidth = settings.chatWidth === CHAT_WIDTH_DEFAULT ? 'default' : 'custom'
  root.dataset.wrapCode = settings.wrapCodeBlocks ? 'on' : 'off'
  root.dataset.reduceMotion = motionReduced(settings) ? 'on' : 'off'
  root.dataset.themedDiffs = settings.themedDiffs ? 'on' : 'off'
  root.dataset.reviewControls = settings.reviewControls
  root.dataset.customFont = settings.customUiFont || settings.uiFont !== 'system' ? 'on' : 'off'
  root.style.colorScheme = theme.includes('light') ? 'light' : 'dark'
  applyZoom(settings)

  const prefs = normalizeBackendPrefs({ ...settings, editorTheme: theme })
  const serialized = JSON.stringify(prefs)
  if (serialized !== syncedPrefs && window.electronAPI?.settings) {
    syncedPrefs = serialized
    void window.electronAPI.settings.sync(prefs).catch(() => {
      syncedPrefs = ''
    })
  }
  window.dispatchEvent(new CustomEvent('vox-appearance'))
}
