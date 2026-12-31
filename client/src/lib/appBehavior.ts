import { useSyncExternalStore } from 'react'
import type { SettingsApi, UsageStats } from '../../../shared/appPrefs'
import type { ComposerMode } from '../components/ComposerPlusMenu'
import { getSettings, motionReduced, subscribeSettings, type AppSettings } from './appearance'

export function useSettings(): AppSettings {
  return useSyncExternalStore(subscribeSettings, getSettings)
}

export function settingsApi(): SettingsApi | undefined {
  return window.electronAPI?.settings
}

/* ---------- account ---------- */

export type AccountInfo = { name: string; email: string }
const ACCOUNT_KEY = 'voxdev.account'

export function rememberAccount(account: AccountInfo | null): void {
  try {
    if (account) {
      localStorage.setItem(ACCOUNT_KEY, JSON.stringify({ name: account.name, email: account.email }))
    } else localStorage.removeItem(ACCOUNT_KEY)
  } catch {
    /* storage unavailable */
  }
}

export function readAccount(): AccountInfo | null {
  try {
    const value = JSON.parse(localStorage.getItem(ACCOUNT_KEY) ?? 'null') as AccountInfo | null
    return value && typeof value.email === 'string' ? value : null
  } catch {
    return null
  }
}

export function displayEmail(email: string, hide = getSettings().hideEmail): string {
  if (!hide || !email) return email
  const at = email.lastIndexOf('@')
  if (at < 0) return `${email.charAt(0)}***`
  return `${email.charAt(0)}***${email.slice(at)}`
}

/** A display name that is really an email address gets masked too. */
export function displayName(account: AccountInfo, hide = getSettings().hideEmail): string {
  const name = account.name || account.email
  return name.includes('@') ? displayEmail(name, hide) : name
}

/* ---------- system helpers ---------- */

export async function copyText(text: string): Promise<boolean> {
  try {
    const api = settingsApi()
    if (api) await api.copyText(text)
    else await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

export function openExternal(url: string): void {
  if (!/^https?:\/\//i.test(url)) return
  const api = settingsApi()
  if (api) void api.openExternal(url)
  else window.open(url, '_blank', 'noopener,noreferrer')
}

export function openDocs(): void {
  const api = settingsApi()
  if (api) void api.openDocs()
  else openExternal('https://github.com/ghosttsuhima/VOXDEV-AI')
}

/* ---------- events ---------- */

export const OPEN_SETTINGS_EVENT = 'vox-open-settings'
export const AI_SETTINGS_EVENT = 'vox-ai-settings'
export const USAGE_EVENT = 'vox-usage'

export function requestSettings(tab?: string, setting?: string): void {
  window.dispatchEvent(new CustomEvent(OPEN_SETTINGS_EVENT, { detail: { tab, setting } }))
}

export function announceAiSettings(): void {
  window.dispatchEvent(new CustomEvent(AI_SETTINGS_EVENT))
}

export function announceUsage(): void {
  window.dispatchEvent(new CustomEvent(USAGE_EVENT))
}

export async function readUsage(): Promise<UsageStats> {
  const api = settingsApi()
  if (api) return api.usage()
  const now = new Date()
  return {
    month: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`,
    requests: 0,
    failed: 0,
    totalMs: 0,
    byModel: {},
    byDay: {}
  }
}

/* ---------- notifications and sound ---------- */

function notify(title: string, body: string): void {
  if (!getSettings().systemNotifications) return
  const text = body.replace(/[#*`>_]/g, '').replace(/\s+/g, ' ').trim().slice(0, 160)
  const api = settingsApi()
  if (api) {
    void api.notify({ title, body: text })
  } else if ('Notification' in window && Notification.permission === 'granted' && !document.hasFocus()) {
    new Notification(title, { body: text, silent: true })
  }
}

export function playCompletionSound(dataUrl = getSettings().completionSoundData): void {
  if (dataUrl) {
    const audio = new Audio(dataUrl)
    audio.volume = 0.6
    void audio.play().catch(() => undefined)
    return
  }
  try {
    const ctx = new AudioContext()
    void ctx.resume().catch(() => undefined)
    const start = ctx.currentTime
    ;[660, 990].forEach((frequency, index) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      const at = start + index * 0.12
      osc.type = 'sine'
      osc.frequency.value = frequency
      gain.gain.setValueAtTime(0.0001, at)
      gain.gain.exponentialRampToValueAtTime(0.16, at + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.4)
      osc.connect(gain).connect(ctx.destination)
      osc.start(at)
      osc.stop(at + 0.42)
    })
    window.setTimeout(() => void ctx.close().catch(() => undefined), 800)
  } catch {
    /* audio unavailable */
  }
}

export function fireConfetti(): void {
  if (motionReduced(getSettings())) return
  const layer = document.createElement('div')
  layer.className = 'vox-confetti'
  layer.setAttribute('aria-hidden', 'true')
  const colors = ['#2ec8f0', '#f5b942', '#ef6f8e', '#6fd08c', '#a78bfa']
  for (let i = 0; i < 70; i++) {
    const piece = document.createElement('i')
    piece.style.left = `${Math.random() * 100}%`
    piece.style.background = colors[i % colors.length]
    piece.style.animationDelay = `${Math.random() * 0.5}s`
    piece.style.animationDuration = `${1.6 + Math.random() * 1.2}s`
    piece.style.setProperty('--drift', `${Math.round(Math.random() * 240 - 120)}px`)
    layer.appendChild(piece)
  }
  document.body.appendChild(layer)
  window.setTimeout(() => layer.remove(), 3600)
}

type AgentOutcome =
  | { ok: true; text: string; approval?: unknown; proposal?: unknown; download?: unknown; preview?: unknown }
  | { ok: false; error: string }

/** Sound, system notification, and usage refresh after an agent turn. */
export function reportAgentOutcome(result: AgentOutcome): void {
  announceUsage()
  const settings = getSettings()
  if (!result.ok) {
    if (result.error !== 'Stopped.') notify('Agent ran into a problem', result.error)
    return
  }
  if (result.approval || result.proposal) {
    notify('Agent needs your approval', result.text)
    return
  }
  if (settings.completionSound) playCompletionSound()
  notify('Agent finished', result.text || 'Your task is complete.')
  if (settings.confetti && (result.download || result.preview)) fireConfetti()
}

export function reportAttention(title: string, detail: string): void {
  notify(title, detail)
}

/* ---------- composer ---------- */

const LAST_MODE_KEY = 'voxdev.lastMode'
const MODES: ComposerMode[] = ['plan', 'debug', 'multitask', 'ask']

export function rememberMode(mode: ComposerMode | null): void {
  try {
    localStorage.setItem(LAST_MODE_KEY, mode ?? 'agent')
  } catch {
    /* storage unavailable */
  }
}

export function initialComposerMode(): ComposerMode | null {
  let mode: string = getSettings().defaultMode
  if (mode === 'last') {
    try {
      mode = localStorage.getItem(LAST_MODE_KEY) ?? 'agent'
    } catch {
      mode = 'agent'
    }
  }
  return MODES.find((item) => item === mode) ?? null
}

export function isSendKey(event: {
  key: string
  shiftKey: boolean
  ctrlKey: boolean
  metaKey: boolean
}): boolean {
  if (event.key !== 'Enter' || event.shiftKey) return false
  return getSettings().ctrlEnterToSend ? event.ctrlKey || event.metaKey : true
}

/** With submit keywords set, a dictated prompt is sent only when it ends with one of them. */
export function splitVoiceSubmit(text: string): { text: string; send: boolean } {
  const keywords = getSettings().voiceSubmitKeywords
  if (!keywords.length) return { text, send: true }
  const trimmed = text.trim().replace(/[\s.!?।,]+$/, '')
  for (const keyword of keywords) {
    const word = keyword.trim().replace(/[\s.!?।,]+$/, '')
    if (!word || !trimmed.toLowerCase().endsWith(word.toLowerCase())) continue
    const before = trimmed.slice(0, trimmed.length - word.length)
    if (before && !/[\s,.!?]$/.test(before)) continue
    return { text: before.replace(/[\s,]+$/, ''), send: true }
  }
  return { text, send: false }
}

/* ---------- keyboard shortcuts ---------- */

export type ShortcutScope = 'home' | 'ide'
export type ShortcutDef = {
  id: string
  label: string
  combo: string
  scope: ShortcutScope | 'all'
  menu?: string[]
}

export const SHORTCUTS: ShortcutDef[] = [
  { id: 'settings', label: 'Open Settings', combo: 'Ctrl+,', scope: 'all', menu: ['file:settings', 'pref:vscode-settings'] },
  { id: 'settings-alt', label: 'Open VOXDEV Settings', combo: 'Ctrl+Shift+J', scope: 'all', menu: ['pref:voxdev-settings'] },
  { id: 'shortcuts', label: 'Keyboard Shortcuts', combo: 'Ctrl+Shift+/', scope: 'all', menu: ['help:keyboard-shortcuts', 'pref:shortcuts'] },
  { id: 'zoom-in', label: 'Zoom In', combo: 'Ctrl+=', scope: 'all', menu: ['view:zoom-in', 'app:zoom-in'] },
  { id: 'zoom-out', label: 'Zoom Out', combo: 'Ctrl+-', scope: 'all', menu: ['view:zoom-out', 'app:zoom-out'] },
  { id: 'zoom-reset', label: 'Reset Zoom', combo: 'Ctrl+0', scope: 'all', menu: ['view:reset-zoom', 'app:zoom-reset'] },
  { id: 'new-chat', label: 'New Chat', combo: 'Ctrl+N', scope: 'home', menu: ['file:new-agent'] },
  { id: 'open-ide', label: 'Open IDE', combo: 'Ctrl+Shift+N', scope: 'home', menu: ['file:open-ide'] },
  { id: 'files', label: 'Toggle Files', combo: 'Ctrl+G', scope: 'home', menu: ['view:files'] },
  { id: 'sidebar', label: 'Toggle Sidebar', combo: 'Ctrl+B', scope: 'home' },
  { id: 'split-down', label: 'Split Down', combo: 'Ctrl+Shift+D', scope: 'home' },
  { id: 'split-right', label: 'Split Right', combo: 'Ctrl+D', scope: 'home' },
  { id: 'ide-new-file', label: 'New File', combo: 'Ctrl+N', scope: 'ide', menu: ['file:new-text'] },
  { id: 'ide-save', label: 'Save File', combo: 'Ctrl+S', scope: 'ide', menu: ['file:save'] },
  { id: 'ide-palette', label: 'Command Palette', combo: 'Ctrl+Shift+P', scope: 'ide', menu: ['view:command-palette', 'help:command-palette'] },
  { id: 'ide-close-tab', label: 'Close Editor', combo: 'Ctrl+F4', scope: 'ide', menu: ['file:close-editor'] },
  { id: 'ide-run', label: 'Run File', combo: 'F5', scope: 'ide', menu: ['run:run-file', 'run:start'] },
  { id: 'ide-run-alt', label: 'Run Without Debugging', combo: 'Ctrl+F5', scope: 'ide', menu: ['run:without-debug'] },
  { id: 'ide-terminal', label: 'Toggle Terminal', combo: 'Ctrl+`', scope: 'ide', menu: ['view:terminal'] },
  { id: 'ide-sidebar', label: 'Toggle Primary Side Bar', combo: 'Ctrl+B', scope: 'ide', menu: ['app:primary-sidebar'] },
  { id: 'ide-agent', label: 'Toggle Agent Panel', combo: 'Ctrl+Alt+B', scope: 'ide', menu: ['app:secondary-sidebar'] },
  { id: 'ide-panel', label: 'Toggle Panel', combo: 'Ctrl+J', scope: 'ide', menu: ['app:panel'] },
  { id: 'ide-wrap', label: 'Toggle Word Wrap', combo: 'Alt+Z', scope: 'ide', menu: ['view:word-wrap'] },
  { id: 'ide-explorer', label: 'Show Explorer', combo: 'Ctrl+Shift+E', scope: 'ide', menu: ['view:explorer'] },
  { id: 'ide-search', label: 'Show Search', combo: 'Ctrl+Shift+F', scope: 'ide', menu: ['view:search', 'edit:find-in-files'] },
  { id: 'ide-scm', label: 'Show Source Control', combo: 'Ctrl+Shift+G', scope: 'ide', menu: ['view:scm'] }
]

export function shortcutsFor(scope: ShortcutScope): ShortcutDef[] {
  return SHORTCUTS.filter((item) => item.scope === 'all' || item.scope === scope)
}

export function shortcutFor(id: string, map = getSettings().shortcuts): string {
  return map[id] ?? SHORTCUTS.find((item) => item.id === id)?.combo ?? ''
}

/** Label shown in menus, following any rebinding. */
export function menuShortcut(menuId: string, fallback?: string, scope: ShortcutScope = 'ide'): string | undefined {
  const def = shortcutsFor(scope).find((item) => item.menu?.includes(menuId))
  return def ? shortcutFor(def.id) || undefined : fallback
}

const CODE_KEYS: Record<string, string> = {
  Backquote: '`',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  NumpadAdd: '=',
  NumpadSubtract: '-',
  Space: 'Space'
}

export function comboFromEvent(event: KeyboardEvent): string {
  const code = event.code || ''
  let key = ''
  if (/^Key[A-Z]$/.test(code)) key = code.slice(3)
  else if (/^Digit\d$/.test(code)) key = code.slice(5)
  else if (/^Numpad\d$/.test(code)) key = code.slice(6)
  else if (/^F\d{1,2}$/.test(code)) key = code
  else if (CODE_KEYS[code]) key = CODE_KEYS[code]
  else if (/^(Arrow\w+|Home|End|PageUp|PageDown|Insert|Delete|Enter|Tab)$/.test(event.key)) {
    key = event.key.replace('Arrow', '')
  } else if (!code && event.key.length === 1) key = event.key === '+' ? '=' : event.key.toUpperCase()
  else if (!code && /^F\d{1,2}$/i.test(event.key)) key = event.key.toUpperCase()
  if (!key) return ''
  const parts: string[] = []
  if (event.ctrlKey || event.metaKey) parts.push('Ctrl')
  if (event.altKey) parts.push('Alt')
  if (event.shiftKey) parts.push('Shift')
  parts.push(key)
  return parts.join('+')
}

export function isBindable(combo: string): boolean {
  if (/^Ctrl\+[CXVAZY]$/.test(combo) || combo === 'Alt+F4') return false
  return /^(Ctrl|Alt)\+/.test(combo) || /^(Shift\+)?F\d{1,2}$/.test(combo)
}

/** True while a dialog or the shortcut recorder owns the keyboard. */
export function keyboardCaptured(): boolean {
  return document.documentElement.dataset.voxCapture === 'on'
}

export function matchShortcut(event: KeyboardEvent, scope: ShortcutScope): string | null {
  if (keyboardCaptured()) return null
  const combo = comboFromEvent(event)
  if (!combo) return null
  const map = getSettings().shortcuts
  return shortcutsFor(scope).find((item) => shortcutFor(item.id, map) === combo)?.id ?? null
}

/* ---------- confirmations ---------- */

export type ConfirmRequest = {
  id?: string
  title: string
  body: string
  confirmLabel: string
  danger?: boolean
  resolve: (ok: boolean) => void
}

export const CONFIRM_EVENT = 'vox-confirm'

export function confirmAction(request: Omit<ConfirmRequest, 'resolve'>): Promise<boolean> {
  if (request.id && getSettings().dismissedDialogs.includes(request.id)) return Promise.resolve(true)
  return new Promise((resolve) => {
    const event = new CustomEvent<ConfirmRequest>(CONFIRM_EVENT, {
      detail: { ...request, resolve },
      cancelable: true
    })
    // The host cancels the event when it takes over the dialog.
    if (window.dispatchEvent(event)) resolve(window.confirm(`${request.title}\n\n${request.body}`))
  })
}
