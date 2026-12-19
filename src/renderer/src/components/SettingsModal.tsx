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

export type { AppSettings } from '../lib/appearance'
export { DEFAULT_SETTINGS } from '../lib/appearance'

export type SettingsTab =
  | 'general'
  | 'appearance'
  | 'agents'
  | 'chat'
  | 'models'
  | 'remote-control'
  | 'source-control'
  | 'code-intelligence'
  | 'plan-usage'
  | 'beta'

const MICROPHONES = ['System Default', 'Microphone Array', 'Headset']
const VOICE_SPEEDS: AppSettings['agentVoiceSpeed'][] = ['0.75x', '1x', '1.25x', '1.5x', '2x']
/** Default ElevenLabs voice. Main process restores this id from .env when needed. */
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
  const [keywordInput, setKeywordInput] = useState('')
  const [isPreviewingVoice, setIsPreviewingVoice] = useState(false)
  const [isIndexing, setIsIndexing] = useState(false)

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

  const toggleModel = (modelName: string): void => {
    update('enabledModels', {
      ...settings.enabledModels,
      [modelName]: !settings.enabledModels[modelName]
    })
  }

  const indexStatus = !settings.codebaseIndexing
    ? 'Indexing is off'
    : isIndexing
      ? 'Indexing workspace…'
      : 'Index is up to date'

  const handleReindex = (): void => {
    if (isIndexing) return
    setIsIndexing(true)
    window.setTimeout(() => setIsIndexing(false), 1400)
  }

  const [voiceKeyDraft, setVoiceKeyDraft] = useState('')
  const [hasVoiceKey, setHasVoiceKey] = useState(false)
  const [deepgramKeyDraft, setDeepgramKeyDraft] = useState('')
  const [hasDeepgramKey, setHasDeepgramKey] = useState(false)
  const [voiceProviderLabel, setVoiceProviderLabel] = useState(
    'ElevenLabs'
  )
  const [voiceFlash, setVoiceFlash] = useState<string | null>(null)
  const [deepgramFlash, setDeepgramFlash] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const snap = await window.electronAPI?.aiSettingsGet?.()
      if (cancelled || !snap) return
      setHasVoiceKey(!!snap.hasVoiceKey)
      setHasDeepgramKey(!!snap.hasDeepgramKey)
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
      window.speechSynthesis?.cancel()
      setIsPreviewingVoice(false)
      return
    }
    setIsPreviewingVoice(true)
    void (async () => {
      const sample = 'This is ElevenLabs.'
      if (window.electronAPI?.aiTts) {
        const result = await window.electronAPI.aiTts({
          text: sample,
          voice: settings.agentVoiceName
        })
        if (result.ok) {
          const { playTtsBase64 } = await import('../lib/voiceAssistant')
          try {
            await playTtsBase64(result.audioBase64, result.mimeType, result.sampleRate || 44100)
          } finally {
            setIsPreviewingVoice(false)
          }
          return
        }
        setVoiceFlash(result.error || 'TTS preview failed')
      }
      const utterance = new SpeechSynthesisUtterance(sample)
      utterance.rate = Number(settings.agentVoiceSpeed.replace('x', '')) || 1
      utterance.onend = () => setIsPreviewingVoice(false)
      window.speechSynthesis?.cancel()
      window.speechSynthesis?.speak(utterance)
      window.setTimeout(() => setIsPreviewingVoice(false), 2200)
    })()
  }

  const handleRemoveKeyword = (word: string): void => {
    update(
      'dictationKeywords',
      settings.dictationKeywords.filter((item) => item !== word)
    )
  }

  const handleAddKeyword = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (event.key !== 'Enter') return
    event.preventDefault()
    const word = keywordInput.trim().toLowerCase()
    if (!word || settings.dictationKeywords.includes(word)) {
      setKeywordInput('')
      return
    }
    update('dictationKeywords', [...settings.dictationKeywords, word])
    setKeywordInput('')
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
              ['general', 'General', 'account billing version language updates'],
              ['appearance', 'Appearance', 'theme color tint contrast transparency font typography chat wrap'],
              ['agents', 'Agents', 'agent'],
              ['chat', 'Chat', 'submit runtime voice dictation microphone'],
              ['models', 'Models', 'model'],
              ['remote-control', 'Remote Control', 'remote ssh'],
              ['source-control', 'Source Control', 'git branch'],
              ['code-intelligence', 'Code Intelligence', 'index autocomplete']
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

          <div className="sm-nav__divider" />

          <button
            type="button"
            className={`sm-nav__item ${activeTab === 'plan-usage' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('plan-usage')}
          >
            <span>Plan &amp; Usage</span>
          </button>

          <button
            type="button"
            className={`sm-nav__item ${activeTab === 'beta' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('beta')}
          >
            <span>Beta</span>
          </button>

          <button
            type="button"
            className="sm-nav__item sm-nav__external"
            onClick={() => window.open('https://docs.voxdev.ai', '_blank', 'noopener,noreferrer')}
          >
            <span>Docs</span>
            <span aria-hidden="true">↗</span>
          </button>
        </nav>

        <section className="sm-main">
          <header className="sm-header">
            <h2>
              {activeTab === 'general' && 'General'}
              {activeTab === 'appearance' && 'Appearance'}
              {activeTab === 'agents' && 'Agents'}
              {activeTab === 'chat' && 'Chat'}
              {activeTab === 'models' && 'Models'}
              {activeTab === 'remote-control' && 'Remote Control'}
              {activeTab === 'source-control' && 'Source Control'}
              {activeTab === 'code-intelligence' && 'Code Intelligence'}
              {activeTab === 'plan-usage' && 'Plan & Usage'}
              {activeTab === 'beta' && 'Beta'}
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

            {activeTab === 'agents' && (
              <div className="sm-card">
                <div className="sm-row">
                  <div className="sm-row__text">
                    <strong>Agents</strong>
                    <span className="sm-subtext">
                      Runtime and message behavior are set in Chat
                    </span>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'chat' && (
              <>
                <div className="sm-card">
                  {matches('Submit with Ctrl+Enter newline primary actions') && (
                    <div className="sm-row">
                      <div className="sm-row__text">
                        <strong>Submit with Ctrl+Enter</strong>
                        <span className="sm-subtext">
                          Ctrl+Enter submits chat, Enter inserts a newline, and primary actions
                          move to Ctrl+Alt+Enter
                        </span>
                      </div>
                      <Toggle
                        checked={settings.submitWithCtrlEnter}
                        onChange={(value) => update('submitWithCtrlEnter', value)}
                      />
                    </div>
                  )}

                  {matches('New Chat Runtime environment agents') && (
                    <div className="sm-row">
                      <div className="sm-row__text">
                        <strong>New Chat Runtime</strong>
                        <span className="sm-subtext">
                          Choose what runtime environment new agents use
                        </span>
                      </div>
                      <select
                        className="sm-select"
                        value={settings.newChatRuntime}
                        onChange={(event) =>
                          update(
                            'newChatRuntime',
                            event.target.value as AppSettings['newChatRuntime']
                          )
                        }
                      >
                        <option value="Last Used">Last Used</option>
                        <option value="Local">Local</option>
                        <option value="Cloud Sandbox">Cloud Sandbox</option>
                      </select>
                    </div>
                  )}

                  {matches('New Messages behavior agent working Steer Queue') && (
                    <div className="sm-row">
                      <div className="sm-row__text">
                        <strong>New Messages</strong>
                        <span className="sm-subtext">
                          Choose the default behavior of messages sent while Agent is working
                        </span>
                      </div>
                      <select
                        className="sm-select"
                        value={settings.newMessagesBehavior}
                        onChange={(event) =>
                          update(
                            'newMessagesBehavior',
                            event.target.value as AppSettings['newMessagesBehavior']
                          )
                        }
                      >
                        <option value="Steer">Steer</option>
                        <option value="Queue">Queue</option>
                        <option value="Interrupt">Interrupt</option>
                      </select>
                    </div>
                  )}

                  {matches('Manually Sent Messages from Queue') && (
                    <div className="sm-row">
                      <div className="sm-row__text">
                        <strong>Manually Sent Messages from Queue</strong>
                        <span className="sm-subtext">
                          Choose the default behavior of messages sent from the queue
                        </span>
                      </div>
                      <select
                        className="sm-select"
                        value={settings.queuedMessagesBehavior}
                        onChange={(event) =>
                          update(
                            'queuedMessagesBehavior',
                            event.target.value as AppSettings['queuedMessagesBehavior']
                          )
                        }
                      >
                        <option value="Steer">Steer</option>
                        <option value="Queue">Queue</option>
                        <option value="Interrupt">Interrupt</option>
                      </select>
                    </div>
                  )}

                  {matches('Usage Summary bottom chat pane') && (
                    <div className="sm-row">
                      <div className="sm-row__text">
                        <strong>Usage Summary</strong>
                        <span className="sm-subtext">
                          When to show the usage summary at the bottom of the chat pane
                        </span>
                      </div>
                      <select
                        className="sm-select"
                        value={settings.usageSummary}
                        onChange={(event) =>
                          update('usageSummary', event.target.value as AppSettings['usageSummary'])
                        }
                      >
                        <option value="Auto">Auto</option>
                        <option value="Always">Always</option>
                        <option value="Never">Never</option>
                      </select>
                    </div>
                  )}
                </div>

                <div className="sm-section-title">Voice &amp; Dictation</div>

                <div className="sm-card">
                  <div className="sm-row sm-row--stack">
                    <div className="sm-row__text">
                      <strong>{voiceProviderLabel}</strong>
                      <span className="sm-subtext">
                        ElevenLabs key stays in <code>.env</code> as <code>ELEVENLABS_API_KEY</code>.
                        A saved <code>sk_</code> voice key is optional.
                        {hasVoiceKey ? ' Key on file.' : ' Using the key from .env.'}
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
                  <div className="sm-row sm-row--stack">
                    <div className="sm-row__text">
                      <strong>Deepgram STT</strong>
                      <span className="sm-subtext">
                        Saved Deepgram keys stay encrypted in local settings. Voice tries Deepgram
                        nova-3 first, then Groq Whisper.
                        {hasDeepgramKey
                          ? ' Key on file.'
                          : ' No Deepgram key yet — Groq Whisper is used until you save one.'}
                      </span>
                    </div>
                    <input
                      type="password"
                      className="sm-input"
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="Deepgram API key"
                      value={deepgramKeyDraft}
                      onChange={(event) => setDeepgramKeyDraft(event.target.value)}
                    />
                    <div className="sm-voice-controls">
                      <button
                        type="button"
                        className="sm-play-btn"
                        onClick={() => {
                          void (async () => {
                            const key = deepgramKeyDraft.trim()
                            if (!key || !window.electronAPI?.aiSettingsSetDeepgramKey) return
                            const result = await window.electronAPI.aiSettingsSetDeepgramKey({ key })
                            setDeepgramKeyDraft('')
                            setHasDeepgramKey(!!result.hasDeepgramKey)
                            setDeepgramFlash(
                              result.ok
                                ? 'Deepgram key saved (encrypted).'
                                : result.error || 'Save failed'
                            )
                          })()
                        }}
                      >
                        Save Deepgram key
                      </button>
                      {hasDeepgramKey && (
                        <button
                          type="button"
                          className="sm-play-btn"
                          onClick={() => {
                            void window.electronAPI?.aiSettingsClearDeepgramKey?.().then((snap) => {
                              setHasDeepgramKey(!!snap.hasDeepgramKey)
                              setDeepgramFlash('Deepgram key cleared.')
                            })
                          }}
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    {deepgramFlash && <span className="sm-subtext">{deepgramFlash}</span>}
                  </div>
                </div>

                {matches('Microphone audio input') && (
                  <div className="sm-card">
                    <div className="sm-row sm-row--stack">
                      <div className="sm-row__top">
                        <strong>Microphone</strong>
                        <select
                          className="sm-select sm-select--mic"
                          value={settings.microphone}
                          onChange={(event) => update('microphone', event.target.value)}
                        >
                          {MICROPHONES.map((mic) => (
                            <option key={mic} value={mic}>
                              {mic}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="sm-mic-meter" aria-hidden="true">
                        <div className="sm-mic-meter__fill" />
                      </div>
                    </div>
                  </div>
                )}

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
                          value={settings.agentVoiceSpeed}
                          onChange={(event) =>
                            update(
                              'agentVoiceSpeed',
                              event.target.value as AppSettings['agentVoiceSpeed']
                            )
                          }
                        >
                          {VOICE_SPEEDS.map((speed) => (
                            <option key={speed} value={speed}>
                              {speed}
                            </option>
                          ))}
                        </select>
                        <select
                          className="sm-select"
                          value={
                            (AGENT_VOICES as readonly string[]).includes(settings.agentVoiceName)
                              ? settings.agentVoiceName
                              : 'Ms9OTvWb99V6DwRHZn6q'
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
                          Choose a preferred language for voice chats. Modify display language in{' '}
                          <button
                            type="button"
                            className="sm-inline-link"
                            onClick={() => setActiveTab('general')}
                          >
                            General
                          </button>
                          .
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

                {matches('Dictation Submission Keywords submit') && (
                  <div className="sm-card">
                    <div className="sm-row sm-row--stack">
                      <div className="sm-row__text">
                        <strong>Dictation Submission Keywords</strong>
                        <span className="sm-subtext">
                          Single keywords that automatically submit a message during dictation
                        </span>
                      </div>
                      <div className="sm-keywords-box">
                        {settings.dictationKeywords.map((word) => (
                          <span key={word} className="sm-keyword-chip">
                            <span>{word}</span>
                            <button
                              type="button"
                              aria-label={`Remove ${word}`}
                              onClick={() => handleRemoveKeyword(word)}
                            >
                              ×
                            </button>
                          </span>
                        ))}
                        <input
                          type="text"
                          className="sm-keyword-input"
                          placeholder="Type keyword & press Enter..."
                          value={keywordInput}
                          onChange={(event) => setKeywordInput(event.target.value)}
                          onKeyDown={handleAddKeyword}
                        />
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}

            {activeTab === 'models' && (
              <>
                <div className="sm-section-title">Enabled Models</div>
                <div className="sm-card">
                  {Object.entries(settings.enabledModels).map(([modelName, enabled]) =>
                    matches(modelName) ? (
                      <div key={modelName} className="sm-row">
                        <strong>{modelName}</strong>
                        <Toggle checked={enabled} onChange={() => toggleModel(modelName)} />
                      </div>
                    ) : null
                  )}
                </div>

                <div className="sm-section-title">API Keys &amp; Local Providers</div>
                <div className="sm-card">
                  {matches('Ollama Local Base URL') && (
                    <div className="sm-row sm-row--stack">
                      <div className="sm-row__text">
                        <strong>Ollama Local Base URL</strong>
                        <span className="sm-subtext">Run offline models locally on your Windows PC</span>
                      </div>
                      <input
                        type="text"
                        className="sm-input"
                        value={settings.ollamaBaseUrl}
                        onChange={(event) => update('ollamaBaseUrl', event.target.value)}
                        placeholder="http://localhost:11434"
                      />
                    </div>
                  )}

                  {matches('Gemini API Key') && (
                    <div className="sm-row sm-row--stack">
                      <div className="sm-row__text">
                        <strong>Gemini API Key</strong>
                        <span className="sm-subtext">Used for Google Gemini models</span>
                      </div>
                      <input
                        type="password"
                        className="sm-input"
                        value={settings.geminiApiKey}
                        onChange={(event) => update('geminiApiKey', event.target.value)}
                        placeholder="AIza..."
                      />
                    </div>
                  )}

                  {matches('OpenRouter API Key') && (
                    <div className="sm-row sm-row--stack">
                      <div className="sm-row__text">
                        <strong>OpenRouter API Key</strong>
                        <span className="sm-subtext">
                          Optional fallback provider for multi-model routing
                        </span>
                      </div>
                      <input
                        type="password"
                        className="sm-input"
                        value={settings.openRouterApiKey}
                        onChange={(event) => update('openRouterApiKey', event.target.value)}
                        placeholder="sk-or-..."
                      />
                    </div>
                  )}
                </div>
              </>
            )}

            {activeTab === 'remote-control' && (
              <>
                <div className="sm-section-title">Remote Access</div>
                <div className="sm-card">
                  {matches('Enable Remote Control') && (
                    <div className="sm-row">
                      <div className="sm-row__text">
                        <strong>Enable Remote Control</strong>
                        <span className="sm-subtext">
                          Allow triggering agents and viewing workspace status remotely
                        </span>
                      </div>
                      <Toggle
                        checked={settings.remoteControlEnabled}
                        onChange={(value) => update('remoteControlEnabled', value)}
                      />
                    </div>
                  )}

                  {matches('Allow Mobile Companion') && (
                    <div className="sm-row">
                      <div className="sm-row__text">
                        <strong>Allow Mobile Companion</strong>
                        <span className="sm-subtext">
                          Approve commands and monitor builds from your phone
                        </span>
                      </div>
                      <Toggle
                        checked={settings.allowMobileConnections}
                        onChange={(value) => update('allowMobileConnections', value)}
                      />
                    </div>
                  )}

                  {matches('SSH Auto-Reconnect') && (
                    <div className="sm-row">
                      <strong>SSH Auto-Reconnect</strong>
                      <Toggle
                        checked={settings.sshAutoReconnect}
                        onChange={(value) => update('sshAutoReconnect', value)}
                      />
                    </div>
                  )}

                  {matches('Local Bridge Port') && (
                    <div className="sm-row">
                      <div className="sm-row__text">
                        <strong>Local Bridge Port</strong>
                        <span className="sm-subtext">Port used for local remote-control tunnel</span>
                      </div>
                      <input
                        type="text"
                        className="sm-input sm-input--sm"
                        value={settings.remotePort}
                        onChange={(event) => update('remotePort', event.target.value)}
                      />
                    </div>
                  )}
                </div>
              </>
            )}

            {activeTab === 'source-control' && (
              <>
                <div className="sm-section-title">Git &amp; Repositories</div>
                <div className="sm-card">
                  {matches('Auto-Fetch Remote Branches') && (
                    <div className="sm-row">
                      <div className="sm-row__text">
                        <strong>Auto-Fetch Remote Branches</strong>
                        <span className="sm-subtext">
                          Periodically fetch changes from origin in the background
                        </span>
                      </div>
                      <Toggle
                        checked={settings.gitAutoFetch}
                        onChange={(value) => update('gitAutoFetch', value)}
                      />
                    </div>
                  )}

                  {matches('AI Commit Messages') && (
                    <div className="sm-row">
                      <div className="sm-row__text">
                        <strong>AI Commit Messages</strong>
                        <span className="sm-subtext">
                          Generate conventional commit messages from staged diffs
                        </span>
                      </div>
                      <Toggle
                        checked={settings.aiCommitMessages}
                        onChange={(value) => update('aiCommitMessages', value)}
                      />
                    </div>
                  )}

                  {matches('Auto-Stage Modified Files') && (
                    <div className="sm-row">
                      <strong>Auto-Stage Modified Files</strong>
                      <Toggle
                        checked={settings.autoStageChanges}
                        onChange={(value) => update('autoStageChanges', value)}
                      />
                    </div>
                  )}

                  {matches('Default Branch Name') && (
                    <div className="sm-row">
                      <strong>Default Branch Name</strong>
                      <input
                        type="text"
                        className="sm-input sm-input--sm"
                        value={settings.defaultBranch}
                        onChange={(event) => update('defaultBranch', event.target.value)}
                      />
                    </div>
                  )}
                </div>
              </>
            )}

            {activeTab === 'code-intelligence' && (
              <>
                <div className="sm-section-title">Indexing &amp; Completions</div>
                <div className="sm-card">
                  {matches('Codebase Indexing') && (
                    <div className="sm-row">
                      <div className="sm-row__text">
                        <strong>Codebase Indexing</strong>
                        <span className="sm-subtext">{indexStatus}</span>
                      </div>
                      <div className="sm-inline-actions">
                        <button
                          type="button"
                          className="sm-btn"
                          disabled={isIndexing}
                          onClick={handleReindex}
                        >
                          {isIndexing ? 'Indexing...' : 'Re-index'}
                        </button>
                        <Toggle
                          checked={settings.codebaseIndexing}
                          onChange={(value) => update('codebaseIndexing', value)}
                        />
                      </div>
                    </div>
                  )}

                  {matches('VOXDEV Tab Autocomplete') && (
                    <div className="sm-row">
                      <div className="sm-row__text">
                        <strong>VOXDEV Tab Autocomplete</strong>
                        <span className="sm-subtext">Multi-line inline code predictions as you type</span>
                      </div>
                      <Toggle
                        checked={settings.tabAutocomplete}
                        onChange={(value) => update('tabAutocomplete', value)}
                      />
                    </div>
                  )}

                  {matches('Inline TypeScript Diagnostics') && (
                    <div className="sm-row">
                      <strong>Inline TypeScript Diagnostics</strong>
                      <Toggle
                        checked={settings.inlineDiagnostics}
                        onChange={(value) => update('inlineDiagnostics', value)}
                      />
                    </div>
                  )}

                  {matches('Semantic Symbol Search') && (
                    <div className="sm-row">
                      <strong>Semantic Symbol Search</strong>
                      <Toggle
                        checked={settings.semanticSearch}
                        onChange={(value) => update('semanticSearch', value)}
                      />
                    </div>
                  )}
                </div>
              </>
            )}

            {activeTab === 'plan-usage' && (
              <>
                <div className="sm-section-title">Current Plan</div>
                <div className="sm-card">
                  <div className="sm-row">
                    <div className="sm-row__text">
                      <strong>VOXDEV AI Pro (Local + Cloud)</strong>
                      <span className="sm-subtext">
                        Unlimited local Ollama usage • 500 fast cloud requests/mo
                      </span>
                    </div>
                    <button type="button" className="sm-btn">
                      Manage Plan ↗
                    </button>
                  </div>
                </div>

                <div className="sm-section-title">Monthly Usage</div>
                <div className="sm-card">
                  <div className="sm-row sm-row--stack">
                    <div className="sm-row__top">
                      <strong>Fast Agent Requests</strong>
                      <span className="sm-subtext">128 / 500</span>
                    </div>
                    <div className="sm-usage-bar">
                      <div className="sm-usage-bar__fill" style={{ width: '26%' }} />
                    </div>
                  </div>

                  <div className="sm-row sm-row--stack">
                    <div className="sm-row__top">
                      <strong>Local Ollama Executions</strong>
                      <span className="sm-subtext">Unlimited</span>
                    </div>
                    <div className="sm-usage-bar">
                      <div className="sm-usage-bar__fill" style={{ width: '100%', opacity: 0.35 }} />
                    </div>
                  </div>
                </div>
              </>
            )}

            {activeTab === 'beta' && (
              <>
                <div className="sm-section-title">Experimental Features</div>
                <div className="sm-card">
                  {matches('Natural Hinglish Voice Commands') && (
                    <div className="sm-row">
                      <div className="sm-row__text">
                        <strong>Natural Hinglish Voice Commands</strong>
                        <span className="sm-subtext">
                          Mixed Hindi + English voice control for IDE actions
                        </span>
                      </div>
                      <Toggle
                        checked={settings.betaHinglishVoice}
                        onChange={(value) => update('betaHinglishVoice', value)}
                      />
                    </div>
                  )}

                  {matches('Time-Machine Undo Checkpoints') && (
                    <div className="sm-row">
                      <div className="sm-row__text">
                        <strong>Time-Machine Undo Checkpoints</strong>
                        <span className="sm-subtext">
                          Instant snapshot rollback before every agent file edit
                        </span>
                      </div>
                      <Toggle
                        checked={settings.betaTimeMachineUndo}
                        onChange={(value) => update('betaTimeMachineUndo', value)}
                      />
                    </div>
                  )}

                  {matches('Multi-Agent Parallel Execution') && (
                    <div className="sm-row">
                      <div className="sm-row__text">
                        <strong>Multi-Agent Parallel Execution</strong>
                        <span className="sm-subtext">
                          Run multiple subagents simultaneously in isolated branches
                        </span>
                      </div>
                      <Toggle
                        checked={settings.betaParallelAgents}
                        onChange={(value) => update('betaParallelAgents', value)}
                      />
                    </div>
                  )}

                  {matches('Experimental UI Transitions') && (
                    <div className="sm-row">
                      <strong>Experimental UI Transitions</strong>
                      <Toggle
                        checked={settings.betaExperimentalUi}
                        onChange={(value) => update('betaExperimentalUi', value)}
                      />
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
