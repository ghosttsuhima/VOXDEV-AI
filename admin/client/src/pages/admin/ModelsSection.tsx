import React, { useState } from 'react'
import { adminApi, type AiModel, type Provider } from './api'
import { Badge, ErrorBox, SectionHeader, Toggle, useAsync, type Notify } from './ui'

const PROVIDERS: Provider[] = ['GROQ', 'GEMINI', 'OPENROUTER', 'OLLAMA_CLOUD']
const PROVIDER_LABEL: Record<Provider, string> = {
  GROQ: 'Groq',
  GEMINI: 'Gemini',
  OPENROUTER: 'OpenRouter',
  OLLAMA_CLOUD: 'Ollama Cloud'
}

type Draft = Omit<AiModel, 'id' | 'priorityOrder'>

const EMPTY_DRAFT: Draft = {
  slug: '',
  displayName: '',
  provider: 'GROQ',
  minPlan: 'FREE',
  isEnabled: true,
  isAutoModeCandidate: false,
  fallbackSlug: null,
  inputCostPer1M: 0,
  outputCostPer1M: 0
}

const CostCell: React.FC<{ value: number; onCommit: (v: number) => void; disabled?: boolean }> = ({
  value,
  onCommit,
  disabled
}) => {
  const [draft, setDraft] = useState(String(value))
  return (
    <input
      className="adm-cost-input"
      type="number"
      min={0}
      step="0.01"
      value={draft}
      disabled={disabled}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        const next = Number(draft)
        if (!Number.isFinite(next) || next < 0) {
          setDraft(String(value))
          return
        }
        if (next !== value) onCommit(next)
      }}
    />
  )
}

export const ModelsSection: React.FC<{ notify: Notify }> = ({ notify }) => {
  const { data, error, reload, setData } = useAsync(
    () => adminApi.get<{ items: AiModel[] }>('/models').then((r) => r.items),
    []
  )
  const [busyId, setBusyId] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT)

  const models = data ?? []

  const patch = async (model: AiModel, body: Partial<AiModel>, label?: string): Promise<void> => {
    setBusyId(model.id)
    setData((list) => list?.map((m) => (m.id === model.id ? { ...m, ...body } : m)) ?? list)
    try {
      const updated = await adminApi.patch<AiModel>(`/models/${model.id}`, body)
      setData((list) => list?.map((m) => (m.id === model.id ? updated : m)) ?? list)
      if (label) notify('ok', label)
    } catch (e) {
      notify('bad', e instanceof Error ? e.message : String(e))
      await reload()
    } finally {
      setBusyId(null)
    }
  }

  const move = async (index: number, delta: -1 | 1): Promise<void> => {
    const target = index + delta
    if (target < 0 || target >= models.length) return
    const next = [...models]
    ;[next[index], next[target]] = [next[target], next[index]]
    setData(next)
    try {
      const res = await adminApi.post<{ items: AiModel[] }>('/models/reorder', { ids: next.map((m) => m.id) })
      setData(res.items)
    } catch (e) {
      notify('bad', e instanceof Error ? e.message : String(e))
      await reload()
    }
  }

  const remove = async (model: AiModel): Promise<void> => {
    if (!window.confirm(`Delete ${model.slug}? Models that fall back to it will lose that fallback.`)) return
    try {
      await adminApi.del(`/models/${model.id}`)
      notify('ok', `Deleted ${model.slug}`)
      await reload()
    } catch (e) {
      notify('bad', e instanceof Error ? e.message : String(e))
    }
  }

  const create = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    try {
      await adminApi.post('/models', draft)
      notify('ok', `Added ${draft.slug}`)
      setDraft(EMPTY_DRAFT)
      setAdding(false)
      await reload()
    } catch (err) {
      notify('bad', err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <section>
      <SectionHeader
        title="Models"
        subtitle="Order sets Auto-mode priority. Disabled or plan-gated models fall back along their chain."
        actions={
          <button type="button" className="adm-btn adm-btn--primary" onClick={() => setAdding((v) => !v)}>
            + Add model
          </button>
        }
      />
      <ErrorBox message={error} onRetry={() => void reload()} />

      {adding && (
        <form className="adm-card adm-inline-form" onSubmit={(e) => void create(e)}>
          <label>
            Slug
            <input required placeholder="openai/gpt-oss-120b" value={draft.slug} onChange={(e) => setDraft({ ...draft, slug: e.target.value })} />
          </label>
          <label>
            Display name
            <input required value={draft.displayName} onChange={(e) => setDraft({ ...draft, displayName: e.target.value })} />
          </label>
          <label>
            Provider
            <select value={draft.provider} onChange={(e) => setDraft({ ...draft, provider: e.target.value as Provider })}>
              {PROVIDERS.map((p) => (
                <option key={p} value={p}>{PROVIDER_LABEL[p]}</option>
              ))}
            </select>
          </label>
          <label>
            Min plan
            <select value={draft.minPlan} onChange={(e) => setDraft({ ...draft, minPlan: e.target.value as 'FREE' | 'PRO' })}>
              <option>FREE</option>
              <option>PRO</option>
            </select>
          </label>
          <label>
            Fallback
            <select value={draft.fallbackSlug ?? ''} onChange={(e) => setDraft({ ...draft, fallbackSlug: e.target.value || null })}>
              <option value="">None</option>
              {models.map((m) => (
                <option key={m.id} value={m.slug}>{m.slug}</option>
              ))}
            </select>
          </label>
          <label>
            In $/1M
            <input type="number" min={0} step="0.01" value={draft.inputCostPer1M} onChange={(e) => setDraft({ ...draft, inputCostPer1M: Number(e.target.value) })} />
          </label>
          <label>
            Out $/1M
            <input type="number" min={0} step="0.01" value={draft.outputCostPer1M} onChange={(e) => setDraft({ ...draft, outputCostPer1M: Number(e.target.value) })} />
          </label>
          <label className="adm-check">
            <input type="checkbox" checked={draft.isAutoModeCandidate} onChange={(e) => setDraft({ ...draft, isAutoModeCandidate: e.target.checked })} />
            Auto candidate
          </label>
          <button type="submit" className="adm-btn adm-btn--primary">Create</button>
        </form>
      )}

      <div className="adm-card adm-card--flush">
        <table className="adm-table">
          <thead>
            <tr>
              <th style={{ width: 70 }}>Order</th>
              <th>Model</th>
              <th>Provider</th>
              <th>Enabled</th>
              <th>Auto</th>
              <th>Min plan</th>
              <th>Fallback</th>
              <th className="num">In $/1M</th>
              <th className="num">Out $/1M</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {models.map((m, i) => (
              <tr key={m.id} className={m.isEnabled ? '' : 'is-dim'}>
                <td>
                  <div className="adm-order">
                    <button type="button" aria-label="Move up" disabled={i === 0} onClick={() => void move(i, -1)}>▲</button>
                    <span>{i + 1}</span>
                    <button type="button" aria-label="Move down" disabled={i === models.length - 1} onClick={() => void move(i, 1)}>▼</button>
                  </div>
                </td>
                <td>
                  <strong>{m.displayName}</strong>
                  <span className="mono adm-sub">{m.slug}</span>
                </td>
                <td>
                  <Badge tone={m.provider === 'OLLAMA_CLOUD' ? 'warn' : 'muted'}>{PROVIDER_LABEL[m.provider]}</Badge>
                </td>
                <td>
                  <Toggle
                    label={`Enable ${m.slug}`}
                    checked={m.isEnabled}
                    disabled={busyId === m.id}
                    onChange={(v) => void patch(m, { isEnabled: v }, `${m.displayName} ${v ? 'enabled' : 'disabled'}`)}
                  />
                </td>
                <td>
                  <Toggle
                    label={`Auto-mode candidate ${m.slug}`}
                    checked={m.isAutoModeCandidate}
                    disabled={busyId === m.id}
                    onChange={(v) => void patch(m, { isAutoModeCandidate: v })}
                  />
                </td>
                <td>
                  <select
                    value={m.minPlan}
                    disabled={busyId === m.id}
                    onChange={(e) => void patch(m, { minPlan: e.target.value as 'FREE' | 'PRO' }, `${m.displayName} now requires ${e.target.value}`)}
                  >
                    <option>FREE</option>
                    <option>PRO</option>
                  </select>
                </td>
                <td>
                  <select
                    value={m.fallbackSlug ?? ''}
                    disabled={busyId === m.id}
                    onChange={(e) => void patch(m, { fallbackSlug: e.target.value || null }, 'Fallback updated')}
                  >
                    <option value="">None</option>
                    {models
                      .filter((o) => o.id !== m.id)
                      .map((o) => (
                        <option key={o.id} value={o.slug}>{o.slug}</option>
                      ))}
                  </select>
                </td>
                <td className="num">
                  <CostCell key={`${m.id}-in-${m.inputCostPer1M}`} value={m.inputCostPer1M} disabled={busyId === m.id} onCommit={(v) => void patch(m, { inputCostPer1M: v }, 'Input cost saved')} />
                </td>
                <td className="num">
                  <CostCell key={`${m.id}-out-${m.outputCostPer1M}`} value={m.outputCostPer1M} disabled={busyId === m.id} onCommit={(v) => void patch(m, { outputCostPer1M: v }, 'Output cost saved')} />
                </td>
                <td>
                  <button type="button" className="adm-btn adm-btn--ghost adm-btn--danger" onClick={() => void remove(m)}>
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="adm-muted">
        Ollama Cloud models are routed only for IDE clients that support that provider; current builds skip them and use the
        fallback.
      </p>
    </section>
  )
}
