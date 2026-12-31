import React, { useCallback, useEffect, useRef, useState } from 'react'
import { VOICE_LANGUAGES, type RunMode, type UsageStats, type VoiceOption } from '../../../../shared/appPrefs'
import type { AiSettingsSnapshot, SavedAgent } from '../../types/electron'
import { getSettings, updateSettings } from '../../lib/appearance'
import { announceAiSettings, announceUsage, confirmAction, openExternal, readUsage, settingsApi, USAGE_EVENT, useSettings } from '../../lib/appBehavior'
import { speakAssistantReply, stopSpeaking } from '../../lib/voiceAssistant'
import { Button, Icon, IconButton, ListRow, NEEDS_APP, Row, SecretField, Section, Select, SelectRow, Stepper, Toggle, ToggleRow, useToast, type Option } from './controls'
import { REGISTRY } from './registry'
import type { TabProps } from './BasicTabs'

type Provider = SavedAgent['provider']

const PROVIDERS: { id: Provider; label: string; placeholder: string; example: string; url: string }[] = [
  { id: 'groq', label: 'Groq', placeholder: 'gsk_…', example: 'openai/gpt-oss-120b', url: 'https://console.groq.com/keys' },
  { id: 'google', label: 'Google', placeholder: 'AIza…', example: 'gemini-2.5-flash', url: 'https://aistudio.google.com/apikey' },
  { id: 'openrouter', label: 'OpenRouter', placeholder: 'sk-or-…', example: 'provider/model-name', url: 'https://openrouter.ai/keys' },
  { id: 'nvidia', label: 'NVIDIA', placeholder: 'nvapi-…', example: 'z-ai/glm-5.3-flash', url: 'https://build.nvidia.com/settings/api-keys' }
]

function useAiSettings(): { snap: AiSettingsSnapshot | null; refresh: (announce?: boolean) => Promise<void> } {
  const [snap, setSnap] = useState<AiSettingsSnapshot | null>(null)
  const refresh = useCallback(async (announce = false) => {
    const next = await window.electronAPI?.aiSettingsGet?.().catch(() => null)
    if (next) setSnap(next)
    if (announce) announceAiSettings()
  }, [])
  useEffect(() => {
    void refresh()
  }, [refresh])
  return { snap, refresh }
}

function hasKey(snap: AiSettingsSnapshot | null, provider: Provider): boolean {
  if (!snap) return false
  if (provider === 'groq') return snap.hasGroqKey
  if (provider === 'google') return snap.hasGoogleKey
  if (provider === 'nvidia') return snap.hasNvidiaKey
  return snap.hasOpenRouterKey
}

function useKeyActions(refresh: (announce?: boolean) => Promise<void>): {
  save: (label: string, call: (() => Promise<{ ok: boolean; error?: string; reboundMessage?: string }> | undefined)) => Promise<boolean>
  clear: (label: string, call: () => Promise<unknown> | undefined) => Promise<void>
} {
  const toast = useToast()
  return {
    save: async (label, call) => {
      const pending = call()
      if (!pending) {
        toast(NEEDS_APP, true)
        return false
      }
      try {
        const result = await pending
        if (!result.ok) {
          toast(result.error || `Could not save the ${label} key.`, true)
          return false
        }
        await refresh(true)
        toast(result.reboundMessage || `${label} key saved`)
        return true
      } catch (error) {
        toast(error instanceof Error ? error.message : String(error), true)
        return false
      }
    },
    clear: async (label, call) => {
      const ok = await confirmAction({
        title: `Remove the ${label} API key?`,
        body: 'Features that use this key stop working until you add it again.',
        confirmLabel: 'Remove',
        danger: true
      })
      if (!ok) return
      await call()
      await refresh(true)
      toast(`${label} key removed`)
    }
  }
}

/* ---------- Plan & Usage ---------- */

function duration(ms: number): string {
  const seconds = Math.round(ms / 1000)
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  return minutes < 60 ? `${minutes}m ${seconds % 60}s` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`
}

export function UsageTab({ go }: TabProps): React.ReactElement {
  const { monthlyLimit } = useSettings()
  const toast = useToast()
  const [usage, setUsage] = useState<UsageStats | null>(null)
  const [draft, setDraft] = useState<string | null>(null)

  useEffect(() => {
    const load = (): void => void readUsage().then(setUsage)
    load()
    window.addEventListener(USAGE_EVENT, load)
    return () => window.removeEventListener(USAGE_EVENT, load)
  }, [])

  const used = usage?.requests ?? 0
  const [year, month] = (usage?.month ?? '2026-01').split('-').map(Number)
  const days = new Date(year, month, 0).getDate()
  const resets = new Date(year, month, 1).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
  const perDay = Array.from({ length: days }, (_, i) => usage?.byDay[String(i + 1).padStart(2, '0')] ?? 0)
  const peak = Math.max(1, ...perDay)
  const models = Object.entries(usage?.byModel ?? {}).sort((a, b) => b[1] - a[1])
  const share = monthlyLimit ? Math.min(100, Math.round((used / monthlyLimit) * 100)) : 0
  const draftValue = Number(draft)

  return (
    <>
      <Section id="current-plan">
        <Row label="Bring Your Own Key" description="You pay your model providers directly. VOXDEV counts requests on this device.">
          <Button onClick={() => go('models', 'api-keys')}>Manage Keys</Button>
        </Row>
        <div className="vs-block">
          <div className="vs-stats">
            <div>
              <strong>{used}</strong>
              <span>Requests</span>
            </div>
            <div>
              <strong>{usage?.failed ?? 0}</strong>
              <span>Failed</span>
            </div>
            <div>
              <strong>{used ? duration((usage?.totalMs ?? 0) / used) : '0s'}</strong>
              <span>Avg. response</span>
            </div>
            <div>
              <strong>{resets}</strong>
              <span>Resets on</span>
            </div>
          </div>
          {monthlyLimit > 0 && (
            <div className="vs-meter-wrap">
              <div className="vs-meter">
                <div className={share >= 90 ? 'is-high' : ''} style={{ width: `${share}%` }} />
              </div>
              <span className="vs-muted">
                {share}% of {monthlyLimit} requests used
              </span>
            </div>
          )}
          <div className="vs-chart" role="img" aria-label="Requests per day this month">
            {perDay.map((count, i) => (
              <div key={i} title={`Day ${i + 1}: ${count}`} className={count ? 'has-value' : ''} style={{ height: `${Math.max(3, (count / peak) * 100)}%` }} />
            ))}
          </div>
        </div>
      </Section>

      <Section title="Usage Limits">
        <Row id="monthly-limit">
          <Select
            value={monthlyLimit > 0 || draft !== null ? 'fixed' : 'unlimited'}
            options={[
              { id: 'unlimited', label: 'Unlimited' },
              { id: 'fixed', label: 'Fixed' }
            ]}
            onChange={(mode) => {
              if (mode === 'fixed') setDraft(String(monthlyLimit || 500))
              else {
                setDraft(null)
                updateSettings({ monthlyLimit: 0 })
              }
            }}
          />
          {(monthlyLimit > 0 || draft !== null) && (
            <>
              <input
                className="vs-input"
                style={{ width: 80 }}
                inputMode="numeric"
                aria-label="Requests per month"
                value={draft ?? String(monthlyLimit)}
                onChange={(event) => setDraft(event.target.value.replace(/\D/g, '').slice(0, 7))}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && draftValue > 0) {
                    updateSettings({ monthlyLimit: draftValue })
                    setDraft(null)
                    toast('Monthly limit saved')
                  }
                }}
              />
              <Button
                kind="primary"
                disabled={draft === null || !(draftValue > 0)}
                onClick={() => {
                  updateSettings({ monthlyLimit: draftValue })
                  setDraft(null)
                  toast('Monthly limit saved')
                }}
              >
                Save
              </Button>
            </>
          )}
        </Row>
        <Row id="reset-usage">
          <Button
            disabled={!used}
            onClick={async () => {
              const ok = await confirmAction({
                title: 'Reset usage for this month?',
                body: 'All request counts for this month go back to zero.',
                confirmLabel: 'Reset',
                danger: true
              })
              if (!ok) return
              const next = await settingsApi()?.resetUsage()
              if (next) setUsage(next)
              announceUsage()
            }}
          >
            Reset
          </Button>
        </Row>
      </Section>

      <Section id="usage-by-model">
        {!models.length && <div className="vs-empty">No requests yet this month.</div>}
        {models.map(([name, count]) => (
          <div key={name} className="vs-usage-row">
            <span className="vs-ellipsis">{name}</span>
            <div className="vs-meter">
              <div style={{ width: `${(count / models[0][1]) * 100}%` }} />
            </div>
            <span className="vs-num">{count}</span>
          </div>
        ))}
      </Section>
    </>
  )
}

/* ---------- Agents ---------- */

const RUN_MODES: Option<RunMode>[] = [
  { id: 'ask', label: 'Ask Every Time', hint: 'Agent asks before it starts a task on your computer' },
  { id: 'allowlist', label: 'Use Allowlist', hint: 'Commands on the allowlist run automatically, others ask first' },
  { id: 'everything', label: 'Run Everything (Unsandboxed)', hint: 'All commands run without asking' }
]

export function AgentsTab(): React.ReactElement {
  const s = useSettings()
  const setRunMode = async (runMode: RunMode): Promise<void> => {
    if (runMode === 'everything' && s.runMode !== 'everything') {
      const ok = await confirmAction({
        id: 'run-everything',
        title: 'Run everything without asking?',
        body: 'Agent will run any command and change files without approval. Only use this if you trust the tasks you give it.',
        confirmLabel: 'Enable',
        danger: true
      })
      if (!ok) return
    }
    updateSettings({ runMode })
  }
  return (
    <>
      <Section id="conversation">
        <SelectRow
          id="default-mode"
          pref="defaultMode"
          options={[
            { id: 'agent', label: 'Agent' },
            { id: 'plan', label: 'Plan' },
            { id: 'debug', label: 'Debug' },
            { id: 'multitask', label: 'Multitask' },
            { id: 'ask', label: 'Ask' },
            { id: 'last', label: 'Last Used' }
          ]}
        />
        <SelectRow
          id="usage-summary"
          pref="usageSummary"
          options={[
            { id: 'auto', label: 'Auto', hint: 'Show near your monthly limit' },
            { id: 'always', label: 'Always' },
            { id: 'never', label: 'Never' }
          ]}
        />
        <SelectRow
          id="text-size"
          pref="chatTextScale"
          options={[
            { id: 0.85, label: 'Small' },
            { id: 1, label: 'Default' },
            { id: 1.15, label: 'Large' },
            { id: 1.3, label: 'Extra Large' }
          ]}
        />
        <SelectRow
          id="queue-messages"
          pref="queueMode"
          options={[
            { id: 'queue', label: 'Send after current message' },
            { id: 'stop-and-send', label: 'Stop & send right away' }
          ]}
        />
        <ToggleRow id="ctrl-enter" pref="ctrlEnterToSend" />
        <ToggleRow id="worked-time" pref="showWorkedTime" />
        <ToggleRow id="response-actions" pref="showResponseActions" />
      </Section>

      <Section id="context-tools">
        <ToggleRow id="web-search" pref="webSearch" />
        <ToggleRow id="web-fetch" pref="webFetch" />
        {s.webFetch && <ListRow id="fetch-allowlist" pref="fetchAllowlist" placeholder="example.com or *.example.com" empty="All domains allowed" />}
        <ToggleRow id="third-party-configs" pref="thirdPartyConfigs" />
      </Section>

      <Section id="execution-approvals">
        <Row id="run-mode" description={RUN_MODES.find((mode) => mode.id === s.runMode)?.hint}>
          <Select value={s.runMode} options={RUN_MODES} onChange={(mode) => void setRunMode(mode)} />
        </Row>
        {s.runMode === 'allowlist' && <ListRow id="command-allowlist" pref="commandAllowlist" placeholder="e.g. npm test" />}
        <ListRow id="command-denylist" pref="commandDenylist" placeholder="e.g. shutdown" />
        <ToggleRow id="file-deletion-protection" pref="fileDeletionProtection" />
        <ToggleRow id="external-file-protection" pref="externalFileProtection" />
        <SelectRow
          id="read-access"
          pref="readAccess"
          options={[
            { id: 'system', label: 'System', hint: 'Read files anywhere on this computer' },
            { id: 'workspace', label: 'Workspace', hint: 'Only read files inside the workspace' }
          ]}
        />
        {s.readAccess === 'workspace' && <ListRow id="read-allowlist" pref="readAllowlist" placeholder="C:\Users\me\notes or D:/docs/**" />}
      </Section>

      <Section id="terminal-editing">
        <ToggleRow id="auto-apply" pref="autoApplyEdits" />
        <ToggleRow id="auto-format" pref="autoFormatEdits" description="Trim trailing whitespace and tidy JSON in files Agent writes" />
        <Row id="command-timeout">
          <Stepper value={s.commandTimeoutMin} min={1} max={60} unit="min" onChange={(commandTimeoutMin) => updateSettings({ commandTimeoutMin })} />
        </Row>
      </Section>
    </>
  )
}

/* ---------- Models ---------- */

export function ModelsTab(): React.ReactElement {
  const s = useSettings()
  const toast = useToast()
  const { snap, refresh } = useAiSettings()
  const keys = useKeyActions(refresh)
  const [filter, setFilter] = useState('')
  const [showAll, setShowAll] = useState(false)
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState('')
  const [provider, setProvider] = useState<Provider>('openrouter')
  const [keysOpen, setKeysOpen] = useState(false)

  const agents = snap?.agents ?? []
  const enabled = agents.filter((agent) => !s.disabledAgents.includes(agent.id))
  const needle = filter.trim().toLowerCase()
  const matching = agents.filter((agent) => `${agent.name} ${agent.model ?? ''} ${agent.provider}`.toLowerCase().includes(needle))
  const shown = showAll || needle ? matching : matching.slice(0, 8)

  const addModel = async (): Promise<void> => {
    const api = settingsApi()
    if (!api) return toast(NEEDS_APP, true)
    const result = await api.addModel({ model: draft.trim(), provider })
    if (!result.ok) return toast(result.error || 'Could not add this model.', true)
    setDraft('')
    setAdding(false)
    setFilter('')
    setShowAll(true)
    await refresh(true)
    toast('Model added')
  }

  const removeModel = async (agent: SavedAgent): Promise<void> => {
    const ok = await confirmAction({
      id: 'remove-model',
      title: `Remove ${agent.name}?`,
      body: 'This model is removed from your list. Your API key stays saved.',
      confirmLabel: 'Remove',
      danger: true
    })
    if (!ok) return
    const result = await window.electronAPI?.aiSettingsRemoveAgent?.({ agentId: agent.id })
    if (result && !result.ok) return toast(result.error || 'Could not remove this model.', true)
    const now = getSettings()
    updateSettings({
      disabledAgents: now.disabledAgents.filter((id) => id !== agent.id),
      codingModel: now.codingModel === agent.id ? '' : now.codingModel
    })
    await refresh(true)
  }

  return (
    <>
      <Section
        id="models"
        description={REGISTRY.models.description}
        bare
        action={
          <IconButton
            icon="refresh"
            label="Refresh models"
            onClick={() => void refresh(true).then(() => toast('Models refreshed'))}
          />
        }
      >
        <div className="vs-toolbar">
          <div className="vs-searchbox">
            <Icon name="search" size={13} />
            <input
              aria-label="Add or search model"
              placeholder="Add or search model"
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && filter.trim() && !matching.length) {
                  setDraft(filter.trim())
                  setAdding(true)
                }
              }}
            />
          </div>
          <Button
            onClick={() => {
              setDraft(filter.trim())
              setAdding(!adding)
            }}
          >
            <Icon name="plus" size={12} /> Add Model
          </Button>
        </div>
        <div className="vs-card">
          {adding && (
            <div className="vs-block vs-inline">
              <Select label="Provider" value={provider} options={PROVIDERS} onChange={setProvider} />
              <input
                className="vs-input vs-input--grow"
                autoFocus
                spellCheck={false}
                aria-label="Model ID"
                placeholder={PROVIDERS.find((item) => item.id === provider)?.example}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && draft.trim()) void addModel()
                }}
              />
              <Button kind="primary" disabled={!draft.trim()} onClick={() => void addModel()}>
                Add
              </Button>
              <Button onClick={() => setAdding(false)}>Cancel</Button>
            </div>
          )}
          {!shown.length && (
            <div className="vs-empty">
              {!window.electronAPI?.aiSettingsGet ? NEEDS_APP : needle ? 'No matching models.' : 'No models yet. Add an API key below to get started.'}
            </div>
          )}
          {shown.map((agent) => {
            const on = !s.disabledAgents.includes(agent.id)
            const family = PROVIDERS.find((item) => item.id === agent.provider)?.label
            return (
              <Row
                key={agent.id}
                label={agent.name}
                description={`${family}${agent.model ? ` · ${agent.model}` : ''}${hasKey(snap, agent.provider) ? '' : ' · API key missing'}`}
              >
                <span className="vs-hover">
                  <IconButton icon="trash" label={`Remove ${agent.name}`} onClick={() => void removeModel(agent)} />
                </span>
                <Toggle
                  checked={on}
                  onChange={(next) => {
                    if (!next && enabled.length <= 1) return toast('Keep at least one model enabled.', true)
                    updateSettings({
                      disabledAgents: next ? s.disabledAgents.filter((id) => id !== agent.id) : [...s.disabledAgents, agent.id]
                    })
                  }}
                />
              </Row>
            )
          })}
          {!needle && matching.length > 8 && (
            <button type="button" className="vs-more" onClick={() => setShowAll(!showAll)}>
              {showAll ? 'Show less' : `View all ${matching.length} models`}
            </button>
          )}
        </div>
      </Section>

      <Section id="task-models">
        <Row id="coding-model">
          <Select
            value={enabled.some((agent) => agent.id === s.codingModel) ? s.codingModel : ''}
            options={[{ id: '', label: 'Default' }, ...enabled.map((agent) => ({ id: agent.id, label: agent.name }))]}
            onChange={(codingModel) => updateSettings({ codingModel })}
          />
        </Row>
        <ToggleRow id="model-fallback" pref="modelFallback" />
      </Section>

      <section className={`vs-section vs-collapsible${keysOpen ? ' is-open' : ''}`} data-setting="api-keys">
        <button type="button" className="vs-collapse" aria-expanded={keysOpen} onClick={() => setKeysOpen(!keysOpen)}>
          <h2 className="vs-section__title">API Keys</h2>
          <Icon name="right" size={13} />
        </button>
        <div className="vs-collapse__body">
          <div className="vs-section__desc vs-collapse__desc">Keys are encrypted and stored on this device.</div>
          <div className="vs-card">
            {PROVIDERS.map((item) => (
              <Row
                key={item.id}
                label={`${item.label} API Key`}
                description={
                  <>
                    You can put in{' '}
                    <button type="button" className="vs-link" onClick={() => openExternal(item.url)}>
                      your {item.label} key
                    </button>{' '}
                    to use {item.label} models at cost.
                  </>
                }
                below={
                  <SecretField
                    saved={hasKey(snap, item.id)}
                    placeholder={item.placeholder}
                    onSave={(key) => keys.save(item.label, () => window.electronAPI?.aiSettingsSetKey?.({ key, provider: item.id }))}
                    onClear={() => void keys.clear(item.label, () => window.electronAPI?.aiSettingsClearKey?.({ provider: item.id }))}
                  />
                }
              />
            ))}
            <Row
              label="Serper API Key"
              description={
                <>
                  Powers the Web Search Tool.{' '}
                  <button type="button" className="vs-link" onClick={() => openExternal('https://serper.dev/api-keys')}>
                    Get a key
                  </button>
                </>
              }
              below={
                <SecretField
                  saved={!!snap?.hasSerperKey}
                  placeholder="Enter your Serper API key"
                  onSave={(key) => keys.save('Serper', () => window.electronAPI?.aiSettingsSetSerperKey?.({ key }))}
                  onClear={() => void keys.clear('Serper', () => window.electronAPI?.aiSettingsClearSerperKey?.())}
                />
              }
            />
          </div>
        </div>
      </section>
    </>
  )
}

/* ---------- Voice ---------- */

export function VoiceTab(): React.ReactElement {
  const s = useSettings()
  const toast = useToast()
  const { snap, refresh } = useAiSettings()
  const keys = useKeyActions(refresh)
  const [voices, setVoices] = useState<VoiceOption[]>([])
  const [playing, setPlaying] = useState(false)
  const off = !s.voiceChat
  const voiceId = snap?.voice?.voiceId || s.agentVoiceName
  const hasVoiceKey = !!snap?.hasVoiceKey

  useEffect(() => {
    let live = true
    void settingsApi()
      ?.voices()
      .then((list) => live && setVoices(list))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [hasVoiceKey])

  const playingRef = useRef(false)
  useEffect(
    () => () => {
      if (playingRef.current) stopSpeaking()
    },
    []
  )

  const preview = async (): Promise<void> => {
    playingRef.current = !playing
    if (playing) {
      stopSpeaking()
      setPlaying(false)
      return
    }
    setPlaying(true)
    const spoken = await speakAssistantReply('Hi, this is VOXDEV. How can I help you today?', voiceId)
    playingRef.current = false
    setPlaying(false)
    if (!spoken.ok && !spoken.stopped) toast(spoken.error || 'Voice preview failed.', true)
  }

  const options = voices.map((voice) => ({ id: voice.id, label: voice.name }))
  if (!options.some((option) => option.id === voiceId)) options.unshift({ id: voiceId, label: voices.length ? voiceId : 'Default' })

  return (
    <>
      <Section>
        <ToggleRow id="voice-chat" pref="voiceChat" />
        <ToggleRow id="wake-word" pref="wakeWord" disabled={off} />
        <Row id="agent-voice" disabled={off}>
          <IconButton icon={playing ? 'stop' : 'play'} label={playing ? 'Stop preview' : 'Preview voice'} disabled={off} onClick={() => void preview()} />
          <Select
            value={voiceId}
            options={options}
            disabled={off}
            onChange={async (id) => {
              updateSettings({ agentVoiceName: id })
              await window.electronAPI?.aiSettingsSetVoice?.({ voiceId: id })
              await refresh(true)
            }}
          />
        </Row>
        <SelectRow
          id="speed"
          pref="voiceSpeed"
          disabled={off}
          options={[0.7, 0.8, 0.9, 1, 1.1, 1.2].map((id) => ({ id, label: `${id.toFixed(1)}x` }))}
        />
        <SelectRow
          id="language"
          pref="voiceLanguage"
          disabled={off}
          options={VOICE_LANGUAGES.map(({ id }) => ({ id, label: id === 'Auto' ? 'Auto-detect' : id }))}
        />
        <ToggleRow id="feedback-sounds" pref="voiceFeedbackSounds" disabled={off} />
        {!off && <ListRow id="submit-keywords" pref="voiceSubmitKeywords" placeholder="e.g. submit" empty="Sends after every pause" />}
      </Section>
      <Section title="Provider">
        <Row
          id="voice-key"
          below={
            <SecretField
              saved={hasVoiceKey}
              placeholder="sk_…"
              onSave={(key) => keys.save('ElevenLabs', () => window.electronAPI?.aiSettingsSetVoiceKey?.({ key }))}
              onClear={() => void keys.clear('ElevenLabs', () => window.electronAPI?.aiSettingsClearVoiceKey?.())}
            />
          }
        />
      </Section>
    </>
  )
}
