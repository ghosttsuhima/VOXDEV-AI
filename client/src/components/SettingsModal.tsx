import React, { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import './SettingsModal.css'
import {
  applyAppearance,
  CODE_FONT_OPTIONS,
  THEME_OPTIONS,
  UI_FONT_OPTIONS,
  type AppSettings,
  type AppTheme
} from '../lib/appearance'
import { speakAssistantReply, stopSpeaking } from '../lib/voiceAssistant'

export type { AppSettings } from '../lib/appearance'
export { DEFAULT_SETTINGS } from '../lib/appearance'

export type SettingsTab = 'general' | 'appearance' | 'chat'

/** Default ElevenLabs voice. The main process uses ELEVENLABS_VOICE_ID from .env when this is a legacy name. */
const AGENT_VOICES = ['Ms9OTvWb99V6DwRHZn6q']
const VOICE_LANGUAGES = ['Auto', 'English', 'Hindi', 'Spanish', 'French', 'German']

interface SettingsModalProps {
  isOpen: boolean
  settings: AppSettings
  onUpdateSettings: (settings: AppSettings) => void
  onClose: () => void
  onSignOut?: () => void
}

function FieldSelect({
  menuId,
  openMenu,
  setOpenMenu,
  value,
  options,
  onChange,
  ariaLabel
}: {
  menuId: string
  openMenu: string | null
  setOpenMenu: (id: string | null) => void
  value: string
  options: readonly { id: string; label: string }[]
  onChange: (id: string) => void
  ariaLabel: string
}): React.ReactElement {
  const open = openMenu === menuId
  const current = options.find((item) => item.id === value) ?? options[0]
  const btnRef = React.useRef<HTMLButtonElement>(null)
  const rect = open ? btnRef.current?.getBoundingClientRect() : null
  return (
    <div className={`sm-field-select ${open ? 'is-open' : ''}`}>
      <button
        ref={btnRef}
        type="button"
        className="sm-field-select__btn"
        aria-label={ariaLabel}
        aria-expanded={open}
        onClick={() => setOpenMenu(open ? null : menuId)}
      >
        <span>{current?.label}</span>
        <span aria-hidden="true">▾</span>
      </button>
      {open &&
        rect &&
        createPortal(
        <div
          className="sm-field-select__menu"
          role="listbox"
          style={{
            position: 'fixed',
            top: Math.min(rect.bottom + 4, window.innerHeight - 8 - options.length * 30),
            left: rect.right - 230,
            width: 230,
            zIndex: 200
          }}
          onMouseDown={(event) => event.stopPropagation()}
        >
          {options.map((item) => (
            <button
              key={item.id}
              type="button"
              role="option"
              aria-selected={item.id === value}
              className={item.id === value ? 'is-selected' : ''}
              onMouseDown={(event) => {
                event.preventDefault()
                event.stopPropagation()
                onChange(item.id)
                setOpenMenu(null)
              }}
            >
              {item.label}
            </button>
          ))}
        </div>,
          document.body
        )}
    </div>
  )
}

function TintPicker({
  hue,
  amount,
  open,
  onToggle,
  onChange
}: {
  hue: number
  amount: number
  open: boolean
  onToggle: () => void
  onChange: (hue: number, amount: number) => void
}): React.ReactElement {
  const btnRef = React.useRef<HTMLButtonElement>(null)
  const rect = open ? btnRef.current?.getBoundingClientRect() : null
  const preview = `hsl(${hue} 72% 58%)`
  return (
    <div className={`sm-tint ${open ? 'is-open' : ''}`}>
      <button
        ref={btnRef}
        type="button"
        className="sm-tint__swatch"
        aria-label="Background tint color"
        aria-expanded={open}
        title="Background tint color"
        style={{ background: preview }}
        onClick={onToggle}
      />
      {open &&
        rect &&
        createPortal(
          <div
            className="sm-tint__pop"
            style={{ top: rect.bottom + 8, left: Math.max(8, rect.right - 196) }}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <input
              className="sm-tint__hue"
              type="range"
              min={0}
              max={360}
              value={hue}
              aria-label="Tint color"
              style={{ '--thumb': preview } as React.CSSProperties}
              onChange={(event) => onChange(Number(event.target.value), amount)}
            />
            <input
              className="sm-tint__amount"
              type="range"
              min={0}
              max={100}
              value={amount}
              aria-label="Tint strength"
              style={
                {
                  '--thumb': preview,
                  background: `linear-gradient(90deg, #8a8a8a, ${preview})`
                } as React.CSSProperties
              }
              onChange={(event) => onChange(hue, Number(event.target.value))}
            />
          </div>,
          document.body
        )}
    </div>
  )
}

function Toggle({
  checked,
  onChange
}: {
  checked: boolean
  onChange: (value: boolean) => void
}): React.ReactElement {
  return (
    <button
      type="button"
      className={`sm-toggle ${checked ? 'is-on' : ''}`}
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
    >
      <span />
    </button>
  )
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  settings,
  onUpdateSettings,
  onClose,
  onSignOut
}) => {
  const [activeTab, setActiveTab] = useState<SettingsTab>('appearance')
  const [query, setQuery] = useState('')
  const [openMenu, setOpenMenu] = useState<string | null>(null)
  const [isPreviewingVoice, setIsPreviewingVoice] = useState(false)

  const update = <K extends keyof AppSettings>(key: K, value: AppSettings[K]): void => {
    const next = { ...settings, [key]: value }
    onUpdateSettings(next)
    applyAppearance(next)
  }

  const updateTint = (hue: number, amount: number): void => {
    const currentHue = Number.isFinite(settings.tintHue) ? settings.tintHue : 192
    const currentAmount = Number.isFinite(settings.tintAmount) ? settings.tintAmount : 0
    const hueChanged = Math.abs(hue - currentHue) > 0.5
    const nextAmount = hueChanged && currentAmount <= 0 ? 80 : amount
    const next = {
      ...settings,
      tintHue: hue,
      tintAmount: nextAmount,
      backgroundTint: nextAmount > 0
    }
    onUpdateSettings(next)
    applyAppearance(next)
  }

  const needle = query.trim().toLowerCase()
  const matches = (text: string): boolean => !needle || text.toLowerCase().includes(needle)

  const [voiceKeyDraft, setVoiceKeyDraft] = useState('')
  const [hasVoiceKey, setHasVoiceKey] = useState(false)
  const [voiceProviderLabel, setVoiceProviderLabel] = useState(
    'ElevenLabs'
  )
  const [voiceFlash, setVoiceFlash] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const snap = await window.electronAPI?.aiSettingsGet?.()
      if (cancelled || !snap) return
      setHasVoiceKey(!!snap.hasVoiceKey)
      if (snap.voiceProviderLabel) setVoiceProviderLabel(snap.voiceProviderLabel)
      if (snap.voice?.voiceId && snap.voice.voiceId !== settings.agentVoiceName) {
        onUpdateSettings({ ...settings, agentVoiceName: snap.voice.voiceId })
      }
    })()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once on open
  }, [])

  const handlePreviewVoice = (): void => {
    if (isPreviewingVoice) {
      stopSpeaking()
      setIsPreviewingVoice(false)
      return
    }
    setIsPreviewingVoice(true)
    void (async () => {
      const sample = 'This is ElevenLabs.'
      const voice = (AGENT_VOICES as readonly string[]).includes(settings.agentVoiceName)
        ? settings.agentVoiceName
        : AGENT_VOICES[0]
      const spoken = await speakAssistantReply(sample, voice)
      setIsPreviewingVoice(false)
      if (!spoken.ok && !spoken.stopped) setVoiceFlash(spoken.error || 'TTS preview failed')
    })()
  }

  useEffect(() => {
    if (!isOpen) return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        if (openMenu) setOpenMenu(null)
        else onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isOpen, onClose, openMenu])

  if (!isOpen) return null

  return (
    <div className="settings-backdrop" onMouseDown={onClose}>
      <div
        className="sm-window"
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
        onMouseDown={(event) => {
          event.stopPropagation()
          const target = event.target as HTMLElement
          if (!target.closest('.sm-field-select, .sm-field-select__menu, .sm-tint, .sm-tint__pop')) {
            setOpenMenu(null)
          }
        }}
      >
        <nav className="sm-nav">
          <label className="sm-search-wrap">
            <span aria-hidden="true">⌕</span>
            <input
              className="sm-search"
              value={query}
              placeholder="Search Settings"
              aria-label="Search settings"
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          {(
            [
              ['general', 'General', 'account sign out'],
              ['appearance', 'Appearance', 'theme color tint contrast transparency font typography chat wrap'],
              ['chat', 'Chat', 'voice dictation language']
            ] as const
          )
            .filter(([, label, keywords]) => matches(`${label} ${keywords}`))
            .map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`sm-nav__item ${activeTab === id ? 'is-active' : ''}`}
              onClick={() => {
                setActiveTab(id)
                setOpenMenu(null)
              }}
            >
              <span>{label}</span>
            </button>
          ))}

        </nav>

        <section className="sm-main">
          <header className="sm-header">
            <h2>
              {activeTab === 'general' && 'General'}
              {activeTab === 'appearance' && 'Appearance'}
              {activeTab === 'chat' && 'Chat'}
            </h2>
            <button type="button" aria-label="Close settings" onClick={onClose}>
              ×
            </button>
          </header>

          <div className="sm-scroll">
            {activeTab === 'general' && (
              <div className="sm-card">
                <div className="sm-row">
                  <div className="sm-row__text">
                    <strong>Account</strong>
                    <span className="sm-subtext">Sign out of this workspace</span>
                  </div>
                  <button
                    type="button"
                    className="sm-text-btn"
                    onClick={() => {
                      onClose()
                      onSignOut?.()
                    }}
                  >
                    Sign out
                  </button>
                </div>
              </div>
            )}

            {activeTab === 'appearance' && (
              <>
                {matches('Theme light dark high contrast') && (
                  <div className="sm-card">
                    <div className="sm-row">
                      <div className="sm-row__text">
                        <strong>Theme</strong>
                        <span className="sm-subtext">
                          Choose between light, dark, or high contrast themes
                        </span>
                      </div>
                      <FieldSelect
                        menuId="theme"
                        openMenu={openMenu}
                        setOpenMenu={setOpenMenu}
                        ariaLabel="Theme"
                        value={settings.theme}
                        options={THEME_OPTIONS}
                        onChange={(id) => update('theme', id as AppTheme)}
                      />
                    </div>
                  </div>
                )}

                {matches('Colors background tint color contrast reduce transparency') && (
                  <div className="sm-kicker">Colors</div>
                )}
                <div className="sm-card">
                  {matches('Background tint color contrast') && (
                    <div className="sm-row">
                      <div className="sm-row__text">
                        <strong>Background tint</strong>
                        <span className="sm-subtext">Color and strength of the theme wash</span>
                      </div>
                      <TintPicker
                        hue={Number.isFinite(settings.tintHue) ? settings.tintHue : 192}
                        amount={Number.isFinite(settings.tintAmount) ? settings.tintAmount : 0}
                        open={openMenu === 'tint'}
                        onToggle={() => setOpenMenu(openMenu === 'tint' ? null : 'tint')}
                        onChange={updateTint}
                      />
                    </div>
                  )}
                  {matches('Reduce Transparency') && (
                    <div className="sm-row">
                      <div className="sm-row__text">
                        <strong>Reduce Transparency</strong>
                      </div>
                      <Toggle
                        checked={settings.reduceTransparency}
                        onChange={(value) => update('reduceTransparency', value)}
                      />
                    </div>
                  )}
                </div>

                {matches('Typography font family code full width wrap') && (
                  <div className="sm-kicker">Typography</div>
                )}
                <div className="sm-card">
                  {matches('Font Family interface') && (
                    <div className="sm-row">
                      <div className="sm-row__text">
                        <strong>Font Family</strong>
                      </div>
                      <FieldSelect
                        menuId="ui-font"
                        openMenu={openMenu}
                        setOpenMenu={setOpenMenu}
                        ariaLabel="Font family"
                        value={settings.uiFont}
                        options={UI_FONT_OPTIONS}
                        onChange={(id) =>
                          update('uiFont', id as AppSettings['uiFont'])
                        }
                      />
                    </div>
                  )}
                  {matches('Code Font Family size monospace') && (
                    <div className="sm-row">
                      <div className="sm-row__text">
                        <strong>Code Font Family</strong>
                      </div>
                      <div className="sm-code-font">
                        <div className="sm-stepper" aria-label="Code font size">
                          <button
                            type="button"
                            aria-label="Decrease code font size"
                            onClick={() =>
                              update('codeFontSize', Math.max(8, settings.codeFontSize - 1))
                            }
                          >
                            −
                          </button>
                          <span>{settings.codeFontSize}</span>
                          <button
                            type="button"
                            aria-label="Increase code font size"
                            onClick={() =>
                              update('codeFontSize', Math.min(24, settings.codeFontSize + 1))
                            }
                          >
                            +
                          </button>
                        </div>
                        <FieldSelect
                          menuId="code-font"
                          openMenu={openMenu}
                          setOpenMenu={setOpenMenu}
                          ariaLabel="Code font family"
                          value={settings.codeFont}
                          options={CODE_FONT_OPTIONS}
                          onChange={(id) =>
                            update('codeFont', id as AppSettings['codeFont'])
                          }
                        />
                      </div>
                    </div>
                  )}
                  {matches('Full-Width Chat') && (
                    <div className="sm-row">
                      <div className="sm-row__text">
                        <strong>Full-Width Chat</strong>
                      </div>
                      <Toggle
                        checked={settings.fullWidthChat}
                        onChange={(value) => update('fullWidthChat', value)}
                      />
                    </div>
                  )}
                  {matches('Wrap Text in Code Blocks') && (
                    <div className="sm-row">
                      <div className="sm-row__text">
                        <strong>Wrap Text in Code Blocks</strong>
                      </div>
                      <Toggle
                        checked={settings.wrapCodeBlocks}
                        onChange={(value) => update('wrapCodeBlocks', value)}
                      />
                    </div>
                  )}
                </div>
              </>
            )}

            {activeTab === 'chat' && (
              <>
                <div className="sm-section-title">Voice &amp; Dictation</div>

                <div className="sm-card">
                  <div className="sm-row sm-row--stack">
                    <div className="sm-row__text">
                      <strong>{voiceProviderLabel}</strong>
                      <span className="sm-subtext">
                        Spoken replies use ElevenLabs. The key is read from <code>.env</code>. A saved
                        voice key is optional.
                        {hasVoiceKey ? ' Key on file.' : ' Using .env.'}
                      </span>
                    </div>
                    <input
                      type="password"
                      className="sm-input"
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="sk_…"
                      value={voiceKeyDraft}
                      onChange={(event) => setVoiceKeyDraft(event.target.value)}
                    />
                    <div className="sm-voice-controls">
                      <button
                        type="button"
                        className="sm-play-btn"
                        onClick={() => {
                          void (async () => {
                            const key = voiceKeyDraft.trim()
                            if (!key || !window.electronAPI?.aiSettingsSetVoiceKey) return
                            const result = await window.electronAPI.aiSettingsSetVoiceKey({ key })
                            setVoiceKeyDraft('')
                            setHasVoiceKey(!!result.hasVoiceKey)
                            setVoiceFlash(
                              result.ok
                                ? 'Voice key saved (encrypted).'
                                : result.error || 'Save failed'
                            )
                          })()
                        }}
                      >
                        Save voice key
                      </button>
                      {hasVoiceKey && (
                        <button
                          type="button"
                          className="sm-play-btn"
                          onClick={() => {
                            void window.electronAPI?.aiSettingsClearVoiceKey?.().then((snap) => {
                              setHasVoiceKey(!!snap.hasVoiceKey)
                              setVoiceFlash('Voice key cleared.')
                            })
                          }}
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    {voiceFlash && <span className="sm-subtext">{voiceFlash}</span>}
                  </div>
                </div>

                <div className="sm-card">
                  {matches('Voice Chat') && (
                    <div className="sm-row">
                      <strong>Voice Chat</strong>
                      <Toggle
                        checked={settings.voiceChat}
                        onChange={(value) => update('voiceChat', value)}
                      />
                    </div>
                  )}

                  {matches('Voice Feedback Sounds task sent result arrives') && (
                    <div className="sm-row">
                      <div className="sm-row__text">
                        <strong>Voice Feedback Sounds</strong>
                        <span className="sm-subtext">
                          Play sounds when a task is sent, a result arrives, or when the agent
                          needs attention
                        </span>
                      </div>
                      <Toggle
                        checked={settings.voiceFeedbackSounds}
                        onChange={(value) => update('voiceFeedbackSounds', value)}
                      />
                    </div>
                  )}

                  {matches('Agent Voice speed Ara Altair') && (
                    <div className="sm-row">
                      <strong>Agent Voice</strong>
                      <div className="sm-voice-controls">
                        <button
                          type="button"
                          className={`sm-play-btn ${isPreviewingVoice ? 'is-playing' : ''}`}
                          title="Preview Agent Voice"
                          onClick={handlePreviewVoice}
                        >
                          {isPreviewingVoice ? '■' : '▶'}
                        </button>
                        <select
                          className="sm-select"
                          value={
                            (AGENT_VOICES as readonly string[]).includes(settings.agentVoiceName)
                              ? settings.agentVoiceName
                              : AGENT_VOICES[0]
                          }
                          onChange={(event) => {
                            const next = event.target.value
                            update('agentVoiceName', next)
                            void window.electronAPI?.aiSettingsSetVoice?.({ voiceId: next })
                          }}
                        >
                          {AGENT_VOICES.map((voice) => (
                            <option key={voice} value={voice}>
                              {voice}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  )}

                  {matches('Language voice chats General') && (
                    <div className="sm-row">
                      <div className="sm-row__text">
                        <strong>Language</strong>
                        <span className="sm-subtext">
                          Choose a preferred language for voice chats.
                        </span>
                      </div>
                      <select
                        className="sm-select"
                        value={settings.voiceLanguage}
                        onChange={(event) => update('voiceLanguage', event.target.value)}
                      >
                        {VOICE_LANGUAGES.map((lang) => (
                          <option key={lang} value={lang}>
                            {lang}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </section>
      </div>
    </div>
  )
}
