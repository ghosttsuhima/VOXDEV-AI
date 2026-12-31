import React, { useEffect, useState } from 'react'
import { adminApi, type PlanConfig } from './api'
import { ErrorBox, num, SectionHeader, Toggle, useAsync, type Notify } from './ui'

const FIELDS: Array<{ key: keyof PlanConfig; label: string; hint: string }> = [
  { key: 'dailyChatLimit', label: 'Daily chat requests', hint: 'CHAT + AGENT_EDIT per day' },
  { key: 'dailyProModelLimit', label: 'Daily PRO-model requests', hint: 'Requests on models with minPlan PRO' },
  { key: 'dailyVoiceSecondsLimit', label: 'Daily voice seconds', hint: 'STT + TTS audio' },
  { key: 'maxContextChars', label: 'Max context (chars)', hint: 'Larger attached files are truncated and cannot be edited' }
]

const PlanCard: React.FC<{ plan: PlanConfig; onSaved: (p: PlanConfig) => void; notify: Notify }> = ({
  plan,
  onSaved,
  notify
}) => {
  const [draft, setDraft] = useState(plan)
  const [busy, setBusy] = useState(false)
  useEffect(() => setDraft(plan), [plan])
  const dirty = FIELDS.some((f) => draft[f.key] !== plan[f.key]) || draft.webSearchEnabled !== plan.webSearchEnabled

  const save = async (): Promise<void> => {
    setBusy(true)
    try {
      const saved = await adminApi.put<PlanConfig>(`/plans/${plan.tier}`, {
        dailyChatLimit: Number(draft.dailyChatLimit),
        dailyProModelLimit: Number(draft.dailyProModelLimit),
        dailyVoiceSecondsLimit: Number(draft.dailyVoiceSecondsLimit),
        maxContextChars: Number(draft.maxContextChars),
        webSearchEnabled: draft.webSearchEnabled
      })
      onSaved({ ...saved, userCount: plan.userCount })
      notify('ok', `${plan.tier} limits saved`)
    } catch (e) {
      notify('bad', e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={`adm-card adm-plan adm-plan--${plan.tier.toLowerCase()}`}>
      <div className="adm-plan__head">
        <h3>{plan.tier}</h3>
        <span className="adm-muted">{num(plan.userCount ?? 0)} users</span>
      </div>
      {FIELDS.map((f) => (
        <label key={f.key} className="adm-stack-field">
          <span>{f.label}</span>
          <input
            type="number"
            min={0}
            value={String(draft[f.key])}
            onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value === '' ? '' : Number(e.target.value) })}
          />
          <small>{f.hint}</small>
        </label>
      ))}
      <div className="adm-field-row">
        <label>Web search</label>
        <Toggle checked={draft.webSearchEnabled} onChange={(v) => setDraft({ ...draft, webSearchEnabled: v })} label="Web search" />
      </div>
      <div className="adm-card__actions">
        <button type="button" className="adm-btn adm-btn--ghost" disabled={!dirty || busy} onClick={() => setDraft(plan)}>
          Reset
        </button>
        <button type="button" className="adm-btn adm-btn--primary" disabled={!dirty || busy} onClick={() => void save()}>
          {busy ? 'Saving…' : 'Save'}
        </button>
      </div>
    </div>
  )
}

export const PlansSection: React.FC<{ notify: Notify }> = ({ notify }) => {
  const { data, error, reload, setData } = useAsync(
    () => adminApi.get<{ items: PlanConfig[] }>('/plans').then((r) => r.items),
    []
  )
  return (
    <section>
      <SectionHeader title="Plans & quotas" subtitle="Daily limits per tier. Changes apply to the next IDE request." />
      <ErrorBox message={error} onRetry={() => void reload()} />
      <div className="adm-grid-3">
        {data?.map((p) => (
          <PlanCard
            key={p.tier}
            plan={p}
            notify={notify}
            onSaved={(saved) => setData((list) => list?.map((x) => (x.tier === saved.tier ? saved : x)) ?? list)}
          />
        ))}
      </div>
    </section>
  )
}
