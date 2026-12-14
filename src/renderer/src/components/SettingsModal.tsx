import React, { useEffect, useState } from 'react'
import './SettingsModal.css'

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

export interface AppSettings {
  fontSize: number
  accent: string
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
  accent: '#3b82f6',
  submitWithCtrlEnter: false,
  newChatRuntime: 'Last Used',
  newMessagesBehavior: 'Steer',
  queuedMessagesBehavior: 'Steer',
  usageSummary: 'Auto',
  microphone: 'System Default',
  voiceChat: true,
  voiceFeedbackSounds: true,
  agentVoiceSpeed: '1x',
  agentVoiceName: 'nadine',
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

const MICROPHONES = ['System Default', 'Microphone Array', 'Headset']
const VOICE_SPEEDS: AppSettings['agentVoiceSpeed'][] = ['0.75x', '1x', '1.25x', '1.5x', '2x']
/** HeyGen Voice Turbo ids (via OpenRouter speech API). */
const AGENT_VOICES = [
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
]
const VOICE_LANGUAGES = ['Auto', 'English', 'Hindi', 'Spanish', 'French', 'German']

interface SettingsModalProps {
  isOpen: boolean
  settings: AppSettings
  onUpdateSettings: (settings: AppSettings) => void
  onClose: () => void
  onSignOut: () => void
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
  const [activeTab, setActiveTab] = useState<SettingsTab>('general')
  const [query, setQuery] = useState('')
  const [keywordInput, setKeywordInput] = useState('')
  const [isPreviewingVoice, setIsPreviewingVoice] = useState(false)
  const [isIndexing, setIsIndexing] = useState(false)

  const update = <K extends keyof AppSettings>(key: K, value: AppSettings[K]): void => {
    onUpdateSettings({ ...settings, [key]: value })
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
  const [voiceProviderLabel, setVoiceProviderLabel] = useState(
    'HeyGen Voice Turbo (via OpenRouter)'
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
      window.speechSynthesis?.cancel()
      setIsPreviewingVoice(false)
      return
    }
    setIsPreviewingVoice(true)
    void (async () => {
      const sample = `This is ${settings.agentVoiceName} on HeyGen Voice Turbo.`
      if (window.electronAPI?.aiTts) {
        const result = await window.electronAPI.aiTts({
          text: sample,
          voice: settings.agentVoiceName
        })
        if (result.ok) {
          const { playPcmBase64 } = await import('../lib/voiceAssistant')
          try {
            await playPcmBase64(result.audioBase64, result.sampleRate || 44100)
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
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isOpen, onClose])

  if (!isOpen) return null

  return (
    <div className="settings-backdrop" onMouseDown={onClose}>
      <div
        className="sm-window"
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <nav className="sm-nav">
          {(
            [
              ['general', 'General'],
              ['appearance', 'Appearance'],
              ['agents', 'Agents'],
              ['chat', 'Chat'],
              ['models', 'Models'],
              ['remote-control', 'Remote Control'],
              ['source-control', 'Source Control'],
              ['code-intelligence', 'Code Intelligence']
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`sm-nav__item ${activeTab === id ? 'is-active' : ''}`}
              onClick={() => setActiveTab(id)}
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
            <input
              className="sm-search"
              value={query}
              placeholder="Search settings"
              aria-label="Search settings"
              onChange={(event) => setQuery(event.target.value)}
            />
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
                      onSignOut()
                    }}
                  >
                    Sign out
                  </button>
                </div>
              </div>
            )}

            {activeTab === 'appearance' && (
              <div className="sm-card">
                <div className="sm-row">
                  <div className="sm-row__text">
                    <strong>Font size</strong>
                    <span className="sm-subtext">Interface text size</span>
                  </div>
                  <input
                    className="sm-number"
                    type="number"
                    min={11}
                    max={20}
                    value={settings.fontSize}
                    aria-label="Font size"
                    onChange={(event) => update('fontSize', Number(event.target.value))}
                  />
                </div>
                <div className="sm-row">
                  <div className="sm-row__text">
                    <strong>Accent</strong>
                    <span className="sm-subtext">Used for the profile avatar and highlights</span>
                  </div>
                  <input
                    type="color"
                    value={settings.accent}
                    aria-label="Accent color"
                    onChange={(event) => update('accent', event.target.value)}
                  />
                </div>
              </div>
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
                        OpenRouter <code>sk-or-v1…</code> key for spoken AI replies. Encrypted as{' '}
                        <code>voice.key</code>
                        {hasVoiceKey ? ' ✓' : ' (not set — may fall back to chat OpenRouter key)'}.
                      </span>
                    </div>
                    <input
                      type="password"
                      className="sm-input"
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="sk-or-v1…"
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
                              : 'nadine'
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
