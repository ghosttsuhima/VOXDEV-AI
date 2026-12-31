import React, { useEffect, useState } from 'react'
import type { ToolCallTrace, ToolDensity } from '../../../../shared/appPrefs'
import {
  activeTheme,
  CHAT_WIDTH_DEFAULT,
  CHAT_WIDTH_FULL,
  CODE_FONT_OPTIONS,
  DEFAULT_SETTINGS,
  getSettings,
  THEME_OPTIONS,
  UI_FONT_OPTIONS,
  updateSettings,
  type AppSettings,
  type FixedTheme
} from '../../lib/appearance'
import {
  comboFromEvent,
  confirmAction,
  displayEmail,
  fireConfetti,
  isBindable,
  playCompletionSound,
  settingsApi,
  shortcutFor,
  shortcutsFor,
  useSettings,
  type AccountInfo,
  type ShortcutScope
} from '../../lib/appBehavior'
import { DiffPreview, ToolTrace } from '../ChatExtras'
import { Button, Icon, IconButton, NEEDS_APP, Row, Section, Select, SelectRow, Slider, Stepper, TextField, Toggle, ToggleRow, useToast, type Option } from './controls'
import type { SettingsTab } from './registry'

export type TabProps = {
  scope: ShortcutScope
  root?: string
  account: AccountInfo | null
  go: (tab: SettingsTab, setting?: string) => void
  onSignOut?: () => void
  onOpenFile?: (path: string) => void
}

export function readLocalFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.onchange = () => resolve(input.files?.[0] ?? null)
    input.oncancel = () => resolve(null)
    input.click()
  })
}

const DENSITY: Option<ToolDensity>[] = [
  { id: 'compact', label: 'Compact', hint: 'One line per tool call' },
  { id: 'detailed', label: 'Detailed', hint: 'Show the output of every tool call' },
  { id: 'grouped', label: 'Grouped', hint: 'Combine similar tool calls' }
]

const SAMPLE_TOOLS: ToolCallTrace[] = [
  { name: 'read_file', target: 'src/app.ts', output: 'export const app = createApp()', ok: true },
  { name: 'read_file', target: 'package.json', output: '{ "name": "demo" }', ok: true },
  { name: 'run_command', target: 'npm test', output: '12 tests passed', ok: true }
]

function DensityRow({ id }: { id: string }): React.ReactElement {
  const { toolDensity } = useSettings()
  return (
    <Row
      id={id}
      below={
        <div className="vs-preview">
          <ToolTrace tools={SAMPLE_TOOLS} />
        </div>
      }
    >
      <Select value={toolDensity} options={DENSITY} onChange={(value) => updateSettings({ toolDensity: value })} />
    </Row>
  )
}

/* ---------- General ---------- */

export function GeneralTab({ scope, account, go, onSignOut }: TabProps): React.ReactElement {
  const s = useSettings()
  const toast = useToast()

  const importVscode = async (): Promise<void> => {
    const api = settingsApi()
    if (!api) return toast(NEEDS_APP, true)
    const result = await api.importVscode()
    if (!result.ok || !result.settings) return toast(result.error || 'Import failed.', true)
    const count = Object.keys(result.settings).length
    const ok = await confirmAction({
      title: 'Import settings from VS Code?',
      body: `${count} editor ${count === 1 ? 'setting' : 'settings'} will replace your current values.`,
      confirmLabel: 'Import'
    })
    if (!ok) return
    const { codeFontFamily, ...rest } = result.settings
    const patch: Partial<AppSettings> = { ...rest }
    if (codeFontFamily) {
      const first = codeFontFamily.split(',')[0].replace(/['"]/g, '').trim().toLowerCase()
      const known = CODE_FONT_OPTIONS.find((option) => option.label.toLowerCase() === first)
      if (known) Object.assign(patch, { codeFont: known.id, customCodeFont: '' })
      else patch.customCodeFont = codeFontFamily
    }
    updateSettings(patch)
    toast(`Imported ${count} ${count === 1 ? 'setting' : 'settings'} from VS Code`)
  }

  const pickSound = async (): Promise<void> => {
    const api = settingsApi()
    let name = ''
    let dataUrl = ''
    if (api) {
      const result = await api.pickSound()
      if (!result.ok) {
        if (result.error) toast(result.error, true)
        return
      }
      name = result.name ?? ''
      dataUrl = result.dataUrl ?? ''
    } else {
      const file = await readLocalFile('.mp3,.wav,.ogg')
      if (!file) return
      if (file.size > 1_000_000) return toast('Choose a sound under 1 MB.', true)
      name = file.name
      dataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.readAsDataURL(file)
      })
    }
    updateSettings({ completionSoundName: name, completionSoundData: dataUrl })
    playCompletionSound(dataUrl)
  }

  const testNotification = async (): Promise<void> => {
    const payload = { title: 'VOXDEV AI', body: 'Notifications are working.', force: true }
    const api = settingsApi()
    if (api) {
      if (!(await api.notify(payload))) toast('Notifications are not supported on this system.', true)
    } else if ('Notification' in window && (await Notification.requestPermission()) === 'granted') {
      new Notification(payload.title, { body: payload.body })
    } else toast('Notifications are blocked in this browser.', true)
  }

  const hidden = s.dismissedDialogs.length
  return (
    <>
      <Section>
        <Row
          id="account"
          description={account ? `Signed in as ${displayEmail(account.email, s.hideEmail) || account.name}` : 'Sign in from the Agents window to manage your account'}
        >
          {account && <Button onClick={() => go('plan-usage')}>Open</Button>}
          {onSignOut && (
            <Button
              onClick={async () => {
                const ok = await confirmAction({
                  id: 'sign-out',
                  title: 'Log out of VOXDEV?',
                  body: 'Your chats and settings stay on this device.',
                  confirmLabel: 'Log Out'
                })
                if (ok) onSignOut()
              }}
            >
              Log Out
            </Button>
          )}
        </Row>
      </Section>

      <Section id="preferences">
        <Row id="editor-settings">
          <Button onClick={() => go('editor')}>Open</Button>
        </Row>
        <Row id="keyboard-shortcuts">
          <Button onClick={() => go('shortcuts')}>Open</Button>
        </Row>
        <Row id="import-vscode">
          <Button onClick={() => void importVscode()}>Import</Button>
        </Row>
        <Row
          id="reset-dialogs"
          description={hidden ? `See warnings and tips that you’ve hidden (${hidden} hidden)` : undefined}
        >
          <Button
            disabled={!hidden}
            onClick={() => {
              updateSettings({ dismissedDialogs: [] })
              toast('Hidden dialogs will show again')
            }}
          >
            Show
          </Button>
        </Row>
      </Section>

      <Section id="layout">
        <DensityRow id="conversation-density" />
        <ToggleRow id="status-bar" pref={scope === 'ide' ? 'statusBar' : 'homeStatusBar'} />
        <SelectRow
          id="review-controls"
          pref="reviewControls"
          options={[
            { id: 'top', label: 'Top' },
            { id: 'bottom', label: 'Bottom' }
          ]}
        />
      </Section>

      <Section id="startup">
        <ToggleRow id="tips" pref="showTips" />
        <SelectRow
          id="window-restoration"
          pref="windowRestoration"
          options={[
            { id: 'default', label: 'Default', hint: 'Open a new chat in the Agents window' },
            { id: 'agent', label: 'Last Chat', hint: 'Reopen your last chat in the Agents window' },
            { id: 'last', label: 'Last Used Windows', hint: 'Reopen your last chat and IDE windows' }
          ]}
        />
      </Section>

      <Section id="notifications">
        <Row id="system-notifications">
          {s.systemNotifications && (
            <Button kind="ghost" onClick={() => void testNotification()}>
              Test
            </Button>
          )}
          <Toggle checked={s.systemNotifications} onChange={(value) => updateSettings({ systemNotifications: value })} />
        </Row>
        <ToggleRow id="warning-notifications" pref="warningNotifications" />
        <ToggleRow
          id="tray-icon"
          pref="trayIcon"
          description="Show VOXDEV in the system tray and keep it running when windows are closed"
        />
        <Row
          id="completion-sound"
          below={
            s.completionSound && (
              <div className="vs-inline">
                <IconButton icon="play" label="Preview sound" onClick={() => playCompletionSound()} />
                <span className="vs-grow vs-ellipsis">{s.completionSoundName || 'Default chime'}</span>
                <Button onClick={() => void pickSound()}>Choose…</Button>
                {s.completionSoundData && (
                  <Button onClick={() => updateSettings({ completionSoundName: '', completionSoundData: '' })}>Reset</Button>
                )}
              </div>
            )
          }
        >
          <Toggle
            checked={s.completionSound}
            onChange={(value) => {
              updateSettings({ completionSound: value })
              if (value) playCompletionSound()
            }}
          />
        </Row>
      </Section>
    </>
  )
}

/* ---------- Appearance ---------- */

const THEMES = THEME_OPTIONS.filter((option): option is Option<FixedTheme> => option.id !== 'system')
const HUE_TRACK = `linear-gradient(90deg, ${[0, 60, 120, 180, 240, 300, 360].map((h) => `hsl(${h} 75% 55%)`).join(', ')})`

function FontRow({ kind }: { kind: 'ui' | 'code' }): React.ReactElement {
  const s = useSettings()
  const ui = kind === 'ui'
  const custom = ui ? s.customUiFont : s.customCodeFont
  const [editing, setEditing] = useState(false)
  const options: Option[] = [
    ...(ui ? UI_FONT_OPTIONS : CODE_FONT_OPTIONS).map(({ id, label }) => ({ id, label })),
    { id: 'custom', label: 'Custom…' }
  ]
  const showCustom = editing || !!custom
  const setCustom = (value: string): void => updateSettings(ui ? { customUiFont: value } : { customCodeFont: value })
  return (
    <Row
      id={ui ? 'ui-font-family' : 'code-font-family'}
      below={
        showCustom && (
          <TextField
            value={custom}
            placeholder={ui ? 'Installed font name, e.g. Inter' : 'Installed font name, e.g. JetBrains Mono'}
            clean={(value) => value.replace(/[^\w\s,'"\-.]/g, '').slice(0, 120)}
            onCommit={setCustom}
          />
        )
      }
    >
      <Select
        value={showCustom ? 'custom' : ui ? s.uiFont : s.codeFont}
        options={options}
        onChange={(id) => {
          if (id === 'custom') return setEditing(true)
          setEditing(false)
          updateSettings(
            ui
              ? { uiFont: id as AppSettings['uiFont'], customUiFont: '' }
              : { codeFont: id as AppSettings['codeFont'], customCodeFont: '' }
          )
        }}
      />
    </Row>
  )
}

export function AppearanceTab(): React.ReactElement {
  const s = useSettings()
  const follow = s.theme === 'system'
  const tint = `hsl(${s.tintHue} 75% 55%)`
  const themeSelect = (key: 'lightTheme' | 'darkTheme' | 'highContrastLightTheme' | 'highContrastDarkTheme'): React.ReactElement => (
    <Select value={s[key]} options={THEMES} onChange={(value) => updateSettings({ [key]: value })} />
  )
  return (
    <>
      <Section>
        <Row id="follow-system">
          <Toggle
            checked={follow}
            onChange={(on) => {
              if (!on) return updateSettings({ theme: activeTheme({ ...s, followHighContrast: false }) })
              const now = s.theme as FixedTheme
              updateSettings({ theme: 'system', ...(now.includes('light') ? { lightTheme: now } : { darkTheme: now }) })
            }}
          />
        </Row>
        {follow ? (
          <>
            <Row id="theme" label="Light Theme" description="Choose the theme used when your system is in light mode">
              {themeSelect('lightTheme')}
            </Row>
            <Row label="Dark Theme" description="Choose the theme used when your system is in dark mode">
              {themeSelect('darkTheme')}
            </Row>
          </>
        ) : (
          <Row id="theme">
            <Select value={s.theme as FixedTheme} options={THEMES} onChange={(theme) => updateSettings({ theme })} />
          </Row>
        )}
        <ToggleRow id="follow-high-contrast" pref="followHighContrast" />
        {s.followHighContrast && (
          <>
            <Row label="High Contrast Light Theme" description="Choose the theme used when your system is in light high contrast mode">
              {themeSelect('highContrastLightTheme')}
            </Row>
            <Row label="High Contrast Dark Theme" description="Choose the theme used when your system is in dark high contrast mode">
              {themeSelect('highContrastDarkTheme')}
            </Row>
          </>
        )}
      </Section>

      <Section
        id="colors"
        action={
          (s.tintHue !== DEFAULT_SETTINGS.tintHue || s.tintAmount !== DEFAULT_SETTINGS.tintAmount) && (
            <Button kind="ghost" onClick={() => updateSettings({ tintHue: DEFAULT_SETTINGS.tintHue, tintAmount: DEFAULT_SETTINGS.tintAmount })}>
              Reset
            </Button>
          )
        }
      >
        <Row id="hue">
          <Slider value={s.tintHue} min={0} max={360} track={HUE_TRACK} format={(v) => `${v}°`} onChange={(tintHue) => updateSettings({ tintHue })} />
        </Row>
        <Row id="intensity">
          <Slider
            value={s.tintAmount}
            min={0}
            max={100}
            track={`linear-gradient(90deg, #777, ${tint})`}
            format={(v) => `${v}%`}
            onChange={(tintAmount) => updateSettings({ tintAmount })}
          />
        </Row>
        <Row id="accent" disabled={s.tintAmount > 0}>
          {s.accent !== DEFAULT_SETTINGS.accent && (
            <Button kind="ghost" onClick={() => updateSettings({ accent: DEFAULT_SETTINGS.accent })}>
              Reset
            </Button>
          )}
          <input
            type="color"
            className="vs-color"
            aria-label="Accent Color"
            disabled={s.tintAmount > 0}
            value={s.accent}
            onChange={(event) => updateSettings({ accent: event.target.value })}
          />
        </Row>
        <ToggleRow id="reduce-transparency" pref="reduceTransparency" />
      </Section>

      <Section id="agent-conversations">
        <DensityRow id="tool-call-density" />
        <Row id="chat-width">
          {s.chatWidth !== CHAT_WIDTH_DEFAULT && (
            <Button kind="ghost" onClick={() => updateSettings({ chatWidth: CHAT_WIDTH_DEFAULT })}>
              Reset
            </Button>
          )}
          <Slider
            value={s.chatWidth}
            min={560}
            max={CHAT_WIDTH_FULL}
            step={20}
            format={(v) => (v >= CHAT_WIDTH_FULL ? 'Full' : `${v}px`)}
            onChange={(chatWidth) => updateSettings({ chatWidth })}
          />
        </Row>
        <Row
          id="code-word-wrap"
          below={
            <pre className="vs-code">
              {'const message = "This is a long line of code that shows how wrapping behaves inside Agent conversations"'}
            </pre>
          }
        >
          <Toggle checked={s.wrapCodeBlocks} onChange={(wrapCodeBlocks) => updateSettings({ wrapCodeBlocks })} />
        </Row>
        <Row id="themed-diffs" below={<DiffPreview diff={'- const retries = 1\n+ const retries = 3'} />}>
          <Toggle checked={s.themedDiffs} onChange={(themedDiffs) => updateSettings({ themedDiffs })} />
        </Row>
      </Section>

      <Section id="typography">
        <Row id="ui-font-size">
          <Stepper value={s.fontSize} min={11} max={18} unit="px" onChange={(fontSize) => updateSettings({ fontSize })} />
        </Row>
        <Row id="code-font-size">
          <Stepper value={s.codeFontSize} min={8} max={32} unit="px" onChange={(codeFontSize) => updateSettings({ codeFontSize })} />
        </Row>
        <FontRow kind="ui" />
        <FontRow kind="code" />
      </Section>

      <Section id="motion">
        <SelectRow
          id="reduce-motion"
          pref="reduceMotion"
          options={[
            { id: 'system', label: 'System' },
            { id: 'on', label: 'On' },
            { id: 'off', label: 'Off' }
          ]}
        />
      </Section>

      <Section id="fun">
        <Row id="confetti">
          <Toggle
            checked={s.confetti}
            onChange={(confetti) => {
              updateSettings({ confetti })
              if (confetti) fireConfetti()
            }}
          />
        </Row>
      </Section>

      <Section id="privacy">
        <ToggleRow id="hide-email" pref="hideEmail" />
      </Section>
    </>
  )
}

/* ---------- Editor ---------- */

export function EditorTab(): React.ReactElement {
  const s = useSettings()
  return (
    <>
      <Section title="Text Editor">
        <Row id="editor-font-size">
          <Stepper value={s.codeFontSize} min={8} max={32} unit="px" onChange={(codeFontSize) => updateSettings({ codeFontSize })} />
        </Row>
        <Row id="tab-size">
          <Stepper value={s.editorTabSize} min={1} max={8} onChange={(editorTabSize) => updateSettings({ editorTabSize })} />
        </Row>
        <ToggleRow id="editor-wrap" pref="editorWordWrap" />
        <ToggleRow id="minimap" pref="editorMinimap" />
        <SelectRow
          id="line-numbers"
          pref="editorLineNumbers"
          options={[
            { id: 'on', label: 'On' },
            { id: 'off', label: 'Off' },
            { id: 'relative', label: 'Relative' }
          ]}
        />
        <SelectRow
          id="cursor-style"
          pref="editorCursorStyle"
          options={[
            { id: 'line', label: 'Line' },
            { id: 'block', label: 'Block' },
            { id: 'underline', label: 'Underline' }
          ]}
        />
        <SelectRow
          id="whitespace"
          pref="editorRenderWhitespace"
          options={[
            { id: 'none', label: 'None' },
            { id: 'selection', label: 'Selection' },
            { id: 'all', label: 'All' }
          ]}
        />
        <ToggleRow id="sticky-scroll" pref="editorStickyScroll" />
      </Section>
      <Section title="Files">
        <ToggleRow id="auto-save" pref="editorAutoSave" />
        <ToggleRow id="format-on-save" pref="editorFormatOnSave" />
      </Section>
    </>
  )
}

/* ---------- Shortcuts ---------- */

function Keys({ combo }: { combo: string }): React.ReactElement {
  if (!combo) return <span className="vs-muted">Unassigned</span>
  return (
    <span className="vs-keys">
      {combo.split('+').map((key) => (
        <kbd key={key}>{key}</kbd>
      ))}
    </span>
  )
}

export function ShortcutsTab({ scope }: TabProps): React.ReactElement {
  const s = useSettings()
  const toast = useToast()
  const [view, setView] = useState<ShortcutScope>(scope)
  const [filter, setFilter] = useState('')
  const [recording, setRecording] = useState<string | null>(null)

  const assign = (id: string, combo: string | null): void => {
    const next = { ...getSettings().shortcuts }
    if (combo === null) delete next[id]
    else next[id] = combo
    updateSettings({ shortcuts: next })
  }

  useEffect(() => {
    if (!recording) return
    document.documentElement.dataset.voxCapture = 'on'
    const onKey = (event: KeyboardEvent): void => {
      event.preventDefault()
      event.stopImmediatePropagation()
      if (event.key === 'Escape') return setRecording(null)
      if (event.key === 'Backspace' && !event.ctrlKey && !event.altKey) {
        assign(recording, '')
        return setRecording(null)
      }
      const combo = comboFromEvent(event)
      if (!combo) return
      if (!isBindable(combo)) return toast('Use Ctrl or Alt with another key, or a function key.', true)
      const clash = (['home', 'ide'] as const)
        .flatMap((where) => {
          const list = shortcutsFor(where)
          return list.some((item) => item.id === recording) ? list : []
        })
        .find((item) => item.id !== recording && shortcutFor(item.id) === combo)
      if (clash) return toast(`${combo} is already used by ${clash.label}.`, true)
      assign(recording, combo)
      setRecording(null)
    }
    const onDown = (event: MouseEvent): void => {
      if (!(event.target as HTMLElement).closest('.vs-record.is-recording')) setRecording(null)
    }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('mousedown', onDown, true)
    return () => {
      delete document.documentElement.dataset.voxCapture
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('mousedown', onDown, true)
    }
  }, [recording, toast])

  const needle = filter.trim().toLowerCase()
  const list = shortcutsFor(view).filter((item) => `${item.label} ${shortcutFor(item.id, s.shortcuts)}`.toLowerCase().includes(needle))

  return (
    <Section
      title="Commands"
      description="Click a shortcut and press the new keys. Backspace removes it and Esc cancels."
      action={
        <Button disabled={!Object.keys(s.shortcuts).length} onClick={() => updateSettings({ shortcuts: {} })}>
          Reset All
        </Button>
      }
      bare
    >
      <div className="vs-toolbar">
        <div className="vs-searchbox">
          <Icon name="search" size={13} />
          <input aria-label="Filter shortcuts" placeholder="Filter shortcuts" value={filter} onChange={(e) => setFilter(e.target.value)} />
        </div>
        <Select
          label="Window"
          value={view}
          options={[
            { id: 'home', label: 'Agents Window' },
            { id: 'ide', label: 'IDE Window' }
          ]}
          onChange={setView}
        />
      </div>
      <div className="vs-card">
        {!list.length && <div className="vs-empty">No shortcuts found.</div>}
        {list.map((item) => (
          <Row key={item.id} label={item.label}>
            {s.shortcuts[item.id] !== undefined && (
              <IconButton
                icon="refresh"
                label={`Reset ${item.label}`}
                onClick={() => {
                  const clash = shortcutsFor(view).find((other) => other.id !== item.id && shortcutFor(other.id) === item.combo)
                  if (clash) return toast(`${item.combo} is used by ${clash.label}. Change that first.`, true)
                  assign(item.id, null)
                }}
              />
            )}
            <button
              type="button"
              className={`vs-record${recording === item.id ? ' is-recording' : ''}`}
              aria-label={`Change shortcut for ${item.label}`}
              onClick={() => setRecording(recording === item.id ? null : item.id)}
            >
              {recording === item.id ? 'Press keys…' : <Keys combo={shortcutFor(item.id, s.shortcuts)} />}
            </button>
          </Row>
        ))}
      </div>
    </Section>
  )
}
