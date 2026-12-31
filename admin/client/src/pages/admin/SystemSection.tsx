import React, { useEffect, useState } from 'react'
import { adminApi, type SystemSetting } from './api'
import { ErrorBox, SectionHeader, Toggle, usd, useAsync, type Notify } from './ui'

type FlagValue = boolean | number | string

function parseFlagInput(raw: string): FlagValue {
  const t = raw.trim()
  if (t === 'true') return true
  if (t === 'false') return false
  if (t !== '' && !Number.isNaN(Number(t))) return Number(t)
  return t
}

export const SystemSection: React.FC<{ notify: Notify }> = ({ notify }) => {
  const { data, error, reload, setData } = useAsync(() => adminApi.get<SystemSetting>('/system'), [])
  const [draft, setDraft] = useState<SystemSetting | null>(null)
  const [busy, setBusy] = useState(false)
  const [flagKey, setFlagKey] = useState('')
  const [flagValue, setFlagValue] = useState('true')

  useEffect(() => setDraft(data), [data])
  if (!draft) return <section><SectionHeader title="System" /><ErrorBox message={error} onRetry={() => void reload()} /></section>

  const dirty = JSON.stringify({ ...draft, spend24hUsd: 0 }) !== JSON.stringify({ ...data, spend24hUsd: 0 })

  const save = async (next: SystemSetting = draft, label = 'System settings saved'): Promise<void> => {
    setBusy(true)
    try {
      const saved = await adminApi.put<SystemSetting>('/system', {
        dailySpendCapUsd: Number(next.dailySpendCapUsd),
        circuitBreakerTriggered: next.circuitBreakerTriggered,
        minSupportedIdeVersion: next.minSupportedIdeVersion,
        forceUpdate: next.forceUpdate,
        announcementBanner: next.announcementBanner?.trim() ? next.announcementBanner : null,
        featureFlags: next.featureFlags
      })
      setData(saved)
      notify('ok', label)
    } catch (e) {
      notify('bad', e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const capPct = draft.dailySpendCapUsd > 0 ? (draft.spend24hUsd / draft.dailySpendCapUsd) * 100 : 0
  const flags = Object.entries(draft.featureFlags).sort(([a], [b]) => a.localeCompare(b))

  return (
    <section>
      <SectionHeader
        title="System"
        subtitle="Kill switch, IDE version policy, announcements and feature flags."
        actions={
          <>
            <button type="button" className="adm-btn adm-btn--ghost" disabled={!dirty || busy} onClick={() => setDraft(data)}>
              Discard
            </button>
            <button type="button" className="adm-btn adm-btn--primary" disabled={!dirty || busy} onClick={() => void save()}>
              {busy ? 'Saving…' : 'Save changes'}
            </button>
          </>
        }
      />
      <ErrorBox message={error} />

      <div className="adm-grid-2">
        <div className={`adm-card${data?.circuitBreakerTriggered ? ' adm-card--danger' : ''}`}>
          <h3>Spend circuit breaker</h3>
          <p className="adm-muted">
            When rolling 24h spend reaches the cap, every AI and voice request is paused until you reset the breaker.
          </p>
          <div className="adm-quota">
            <div className="adm-quota__head">
              <span>24h spend</span>
              <span>
                {usd(draft.spend24hUsd, 4)} / {usd(Number(draft.dailySpendCapUsd) || 0)}
              </span>
            </div>
            <span className={`adm-meter${capPct >= 100 ? ' is-full' : ''}`}>
              <span style={{ width: `${Math.min(100, capPct)}%` }} />
            </span>
          </div>
          <label className="adm-stack-field">
            <span>Daily spend cap (USD, 0 = no cap)</span>
            <input type="number" min={0} step="0.5" value={draft.dailySpendCapUsd} onChange={(e) => setDraft({ ...draft, dailySpendCapUsd: Number(e.target.value) })} />
          </label>
          <div className="adm-field-row">
            <label>Breaker tripped</label>
            <Toggle checked={draft.circuitBreakerTriggered} onChange={(v) => setDraft({ ...draft, circuitBreakerTriggered: v })} label="Circuit breaker" />
          </div>
          {data?.circuitBreakerTriggered ? (
            <button
              type="button"
              className="adm-btn adm-btn--primary"
              disabled={busy}
              onClick={() => void save({ ...draft, circuitBreakerTriggered: false }, 'Circuit breaker reset — traffic resumed')}
            >
              Reset breaker now
            </button>
          ) : (
            <button
              type="button"
              className="adm-btn adm-btn--danger-solid"
              disabled={busy}
              onClick={() => {
                if (window.confirm('Pause ALL AI and voice traffic for every user now?')) {
                  void save({ ...draft, circuitBreakerTriggered: true }, 'Kill switch engaged')
                }
              }}
            >
              Engage kill switch
            </button>
          )}
        </div>

        <div className="adm-card">
          <h3>IDE version policy</h3>
          <label className="adm-stack-field">
            <span>Minimum supported IDE version</span>
            <input value={draft.minSupportedIdeVersion} onChange={(e) => setDraft({ ...draft, minSupportedIdeVersion: e.target.value })} placeholder="1.0.0" />
            <small>Older clients see an update notice.</small>
          </label>
          <div className="adm-field-row">
            <label>Force update (block old clients)</label>
            <Toggle checked={draft.forceUpdate} onChange={(v) => setDraft({ ...draft, forceUpdate: v })} label="Force update" />
          </div>

          <h3>Announcement banner</h3>
          <textarea
            rows={3}
            maxLength={500}
            placeholder="Shown at the top of every signed-in IDE window. Leave empty to hide."
            value={draft.announcementBanner ?? ''}
            onChange={(e) => setDraft({ ...draft, announcementBanner: e.target.value })}
          />
          <small className="adm-muted">{(draft.announcementBanner ?? '').length}/500</small>
        </div>
      </div>

      <div className="adm-card">
        <h3>Feature flags</h3>
        <table className="adm-table adm-table--compact">
          <thead>
            <tr>
              <th>Flag</th>
              <th>Value</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {flags.map(([key, value]) => (
              <tr key={key}>
                <td className="mono">{key}</td>
                <td>
                  {typeof value === 'boolean' ? (
                    <Toggle checked={value} label={key} onChange={(v) => setDraft({ ...draft, featureFlags: { ...draft.featureFlags, [key]: v } })} />
                  ) : (
                    <input
                      value={String(value)}
                      onChange={(e) => setDraft({ ...draft, featureFlags: { ...draft.featureFlags, [key]: parseFlagInput(e.target.value) } })}
                    />
                  )}
                </td>
                <td>
                  <button
                    type="button"
                    className="adm-btn adm-btn--ghost adm-btn--danger"
                    onClick={() => {
                      const next = { ...draft.featureFlags }
                      delete next[key]
                      setDraft({ ...draft, featureFlags: next })
                    }}
                  >
                    Remove
                  </button>
                </td>
              </tr>
            ))}
            <tr>
              <td><input className="mono" placeholder="newFlagName" value={flagKey} onChange={(e) => setFlagKey(e.target.value.trim())} /></td>
              <td><input placeholder="true / false / 42 / text" value={flagValue} onChange={(e) => setFlagValue(e.target.value)} /></td>
              <td>
                <button
                  type="button"
                  className="adm-btn"
                  disabled={!/^[A-Za-z][A-Za-z0-9_.-]*$/.test(flagKey) || flagKey in draft.featureFlags}
                  onClick={() => {
                    setDraft({ ...draft, featureFlags: { ...draft.featureFlags, [flagKey]: parseFlagInput(flagValue) } })
                    setFlagKey('')
                    setFlagValue('true')
                  }}
                >
                  Add flag
                </button>
              </td>
            </tr>
          </tbody>
        </table>
        <p className="adm-muted">
          Built-in flags: <span className="mono">voiceAssistant</span>, <span className="mono">agentEdits</span>,{' '}
          <span className="mono">webSearch</span>, <span className="mono">allowUnregisteredModels</span>.
        </p>
      </div>
    </section>
  )
}
