import React, { useEffect } from 'react'
import { adminApi, type FeatureType } from './api'
import { Badge, compact, ErrorBox, num, SectionHeader, usd, useAsync } from './ui'

type Overview = {
  kpis: {
    totalUsers: number
    activeProUsers: number
    suspendedUsers: number
    activeUsers24h: number
    spend24hUsd: number
    dailySpendCapUsd: number
    spendCapUsedPct: number
    circuitBreakerTriggered: boolean
    requests24h: number
    errors24h: number
    rateLimited24h: number
    errorRatePct: number
    avgLatencyMs24h: number
    tokensIn24h: number
    tokensOut24h: number
  }
  daily: Array<{
    date: string
    spendUsd: number
    tokensIn: number
    tokensOut: number
    audioSeconds: number
    requests: number
    errors: number
    rateLimited: number
  }>
  byFeature24h: Array<{ featureType: FeatureType; requests: number; spendUsd: number }>
  topModels7d: Array<{ modelSlug: string; requests: number; spendUsd: number; tokensIn: number; tokensOut: number }>
  generatedAt: string
}

const Kpi: React.FC<{ label: string; value: string; hint?: React.ReactNode; tone?: 'ok' | 'warn' | 'bad' }> = ({
  label,
  value,
  hint,
  tone
}) => (
  <div className={`adm-kpi${tone ? ` adm-kpi--${tone}` : ''}`}>
    <span className="adm-kpi__label">{label}</span>
    <strong className="adm-kpi__value">{value}</strong>
    {hint && <span className="adm-kpi__hint">{hint}</span>}
  </div>
)

export const OverviewSection: React.FC = () => {
  const { data, error, loading, reload } = useAsync(() => adminApi.get<Overview>('/overview'), [])

  useEffect(() => {
    const t = setInterval(() => void reload(), 30_000)
    return () => clearInterval(t)
  }, [reload])

  const k = data?.kpis
  const maxSpend = Math.max(0.0001, ...(data?.daily.map((d) => d.spendUsd) ?? [0]))
  const maxTokens = Math.max(1, ...(data?.daily.map((d) => d.tokensIn + d.tokensOut) ?? [0]))
  const capTone = !k ? undefined : k.circuitBreakerTriggered || k.spendCapUsedPct >= 100 ? 'bad' : k.spendCapUsedPct >= 75 ? 'warn' : 'ok'

  return (
    <section>
      <SectionHeader
        title="Overview"
        subtitle="Live health of VOXDEV AI across all IDE clients (rolling 24 hours)."
        actions={
          <button type="button" className="adm-btn adm-btn--ghost" onClick={() => void reload()} disabled={loading}>
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
        }
      />
      <ErrorBox message={error} onRetry={() => void reload()} />

      {k && (
        <>
          {k.circuitBreakerTriggered && (
            <div className="adm-alert adm-alert--bad">
              Circuit breaker is ON — every AI and voice request is paused. Raise the cap or reset it under System.
            </div>
          )}
          <div className="adm-kpis">
            <Kpi label="Total users" value={num(k.totalUsers)} hint={`${num(k.activeUsers24h)} active in 24h · ${num(k.suspendedUsers)} suspended`} />
            <Kpi label="Active Pro users" value={num(k.activeProUsers)} hint="PRO + TEAM, status active" />
            <Kpi
              label="24h API spend"
              value={usd(k.spend24hUsd)}
              tone={capTone}
              hint={
                <>
                  of {usd(k.dailySpendCapUsd)} cap · {k.spendCapUsedPct.toFixed(1)}%
                  <span className="adm-meter">
                    <span style={{ width: `${Math.min(100, k.spendCapUsedPct)}%` }} />
                  </span>
                </>
              }
            />
            <Kpi label="24h requests" value={num(k.requests24h)} hint={`${num(k.rateLimited24h)} rate-limited · avg ${num(k.avgLatencyMs24h)} ms`} />
            <Kpi
              label="Error rate"
              value={`${k.errorRatePct.toFixed(2)}%`}
              tone={k.errorRatePct >= 5 ? 'bad' : k.errorRatePct >= 2 ? 'warn' : 'ok'}
              hint={`${num(k.errors24h)} errors in 24h`}
            />
            <Kpi label="24h tokens" value={compact(k.tokensIn24h + k.tokensOut24h)} hint={`${compact(k.tokensIn24h)} in · ${compact(k.tokensOut24h)} out`} />
          </div>

          <div className="adm-grid-2">
            <div className="adm-card">
              <h3>Daily spend (7 days)</h3>
              <div className="adm-bars">
                {data!.daily.map((d) => (
                  <div key={d.date} className="adm-bar" title={`${d.date}: ${usd(d.spendUsd, 4)} · ${num(d.requests)} requests`}>
                    <span className="adm-bar__value">{usd(d.spendUsd)}</span>
                    <div className="adm-bar__track">
                      <div className="adm-bar__fill" style={{ height: `${(d.spendUsd / maxSpend) * 100}%` }} />
                    </div>
                    <span className="adm-bar__label">{d.date.slice(5)}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="adm-card">
              <h3>Daily tokens (7 days)</h3>
              <div className="adm-bars">
                {data!.daily.map((d) => (
                  <div key={d.date} className="adm-bar" title={`${d.date}: ${num(d.tokensIn)} in / ${num(d.tokensOut)} out`}>
                    <span className="adm-bar__value">{compact(d.tokensIn + d.tokensOut)}</span>
                    <div className="adm-bar__track adm-bar__track--stack">
                      <div className="adm-bar__fill adm-bar__fill--out" style={{ height: `${(d.tokensOut / maxTokens) * 100}%` }} />
                      <div className="adm-bar__fill adm-bar__fill--in" style={{ height: `${(d.tokensIn / maxTokens) * 100}%` }} />
                    </div>
                    <span className="adm-bar__label">{d.date.slice(5)}</span>
                  </div>
                ))}
              </div>
              <div className="adm-legend">
                <span><i className="adm-dot adm-dot--in" /> Input</span>
                <span><i className="adm-dot adm-dot--out" /> Output</span>
              </div>
            </div>
          </div>

          <div className="adm-grid-2">
            <div className="adm-card">
              <h3>Top models by spend (7 days)</h3>
              <table className="adm-table adm-table--compact">
                <thead>
                  <tr>
                    <th>Model</th>
                    <th className="num">Requests</th>
                    <th className="num">Tokens</th>
                    <th className="num">Spend</th>
                  </tr>
                </thead>
                <tbody>
                  {data!.topModels7d.length === 0 && (
                    <tr>
                      <td colSpan={4} className="adm-empty">No model usage yet.</td>
                    </tr>
                  )}
                  {data!.topModels7d.map((m) => (
                    <tr key={m.modelSlug}>
                      <td className="mono">{m.modelSlug}</td>
                      <td className="num">{num(m.requests)}</td>
                      <td className="num">{compact(m.tokensIn + m.tokensOut)}</td>
                      <td className="num">{usd(m.spendUsd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="adm-card">
              <h3>Traffic by feature (24h)</h3>
              <table className="adm-table adm-table--compact">
                <thead>
                  <tr>
                    <th>Feature</th>
                    <th className="num">Requests</th>
                    <th className="num">Spend</th>
                  </tr>
                </thead>
                <tbody>
                  {data!.byFeature24h.length === 0 && (
                    <tr>
                      <td colSpan={3} className="adm-empty">No traffic in the last 24 hours.</td>
                    </tr>
                  )}
                  {data!.byFeature24h.map((f) => (
                    <tr key={f.featureType}>
                      <td>
                        <Badge tone="info">{f.featureType}</Badge>
                      </td>
                      <td className="num">{num(f.requests)}</td>
                      <td className="num">{usd(f.spendUsd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </section>
  )
}
