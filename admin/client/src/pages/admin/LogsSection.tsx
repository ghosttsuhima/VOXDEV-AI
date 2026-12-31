import React, { useEffect, useState } from 'react'
import { adminApi, qs, type FeatureType, type Paged, type UsageLog, type UsageStatus } from './api'
import { Badge, ErrorBox, num, Pager, SectionHeader, Toggle, useAsync } from './ui'

const STATUSES: UsageStatus[] = ['SUCCESS', 'RATE_LIMITED', 'ERROR']
const FEATURES: FeatureType[] = ['CHAT', 'AGENT_EDIT', 'VOICE_STT', 'VOICE_TTS', 'WEB_SEARCH']

const statusTone = (s: UsageStatus): 'ok' | 'warn' | 'bad' => (s === 'SUCCESS' ? 'ok' : s === 'RATE_LIMITED' ? 'warn' : 'bad')

export const LogsSection: React.FC = () => {
  const [statuses, setStatuses] = useState<UsageStatus[]>([])
  const [features, setFeatures] = useState<FeatureType[]>([])
  const [email, setEmail] = useState('')
  const [debouncedEmail, setDebouncedEmail] = useState('')
  const [page, setPage] = useState(1)
  const [live, setLive] = useState(true)
  const [expanded, setExpanded] = useState<string | null>(null)

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedEmail(email.trim())
      setPage(1)
    }, 300)
    return () => clearTimeout(t)
  }, [email])

  const { data, error, loading, reload } = useAsync(
    () =>
      adminApi.get<Paged<UsageLog>>(
        `/logs${qs({ status: statuses.join(','), featureType: features.join(','), email: debouncedEmail, page, pageSize: 50 })}`
      ),
    [statuses, features, debouncedEmail, page]
  )

  useEffect(() => {
    if (!live || page !== 1) return
    const t = setInterval(() => void reload(), 5_000)
    return () => clearInterval(t)
  }, [live, page, reload])

  const toggleIn = <T,>(list: T[], value: T): T[] => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value])

  return (
    <section>
      <SectionHeader
        title="Live telemetry"
        subtitle="Every AI and voice call reported by IDE clients, newest first."
        actions={
          <div className="adm-live">
            <Toggle checked={live} onChange={setLive} label="Live tail" />
            <span>{live && page === 1 ? 'Live (5s)' : 'Paused'}</span>
            {loading && <span className="adm-spinner" />}
          </div>
        }
      />
      <div className="adm-filters">
        <input className="adm-search" placeholder="Filter by user email…" value={email} onChange={(e) => setEmail(e.target.value)} />
        <div className="adm-chips">
          {STATUSES.map((s) => (
            <button
              key={s}
              type="button"
              className={`adm-chip${statuses.includes(s) ? ' is-on' : ''}`}
              onClick={() => {
                setStatuses((l) => toggleIn(l, s))
                setPage(1)
              }}
            >
              {s}
            </button>
          ))}
        </div>
        <div className="adm-chips">
          {FEATURES.map((f) => (
            <button
              key={f}
              type="button"
              className={`adm-chip${features.includes(f) ? ' is-on' : ''}`}
              onClick={() => {
                setFeatures((l) => toggleIn(l, f))
                setPage(1)
              }}
            >
              {f}
            </button>
          ))}
        </div>
      </div>
      <ErrorBox message={error} onRetry={() => void reload()} />
      <div className="adm-card adm-card--flush">
        <table className="adm-table adm-table--hover adm-table--compact">
          <thead>
            <tr>
              <th>Time</th>
              <th>User</th>
              <th>Feature</th>
              <th>Model</th>
              <th>Status</th>
              <th className="num">Tokens in/out</th>
              <th className="num">Audio</th>
              <th className="num">Latency</th>
              <th className="num">Cost</th>
            </tr>
          </thead>
          <tbody>
            {data?.items.length === 0 && (
              <tr>
                <td colSpan={9} className="adm-empty">No telemetry matches these filters.</td>
              </tr>
            )}
            {data?.items.map((log) => (
              <React.Fragment key={log.id}>
                <tr onClick={() => setExpanded((id) => (id === log.id ? null : log.id))}>
                  <td className="mono">{new Date(log.createdAt).toLocaleTimeString()}</td>
                  <td>{log.user?.email ?? log.userId}</td>
                  <td><Badge tone="info">{log.featureType}</Badge></td>
                  <td className="mono">
                    {log.modelSlug ?? '—'} {log.isProModel && <Badge tone="warn">PRO</Badge>}
                  </td>
                  <td><Badge tone={statusTone(log.status)}>{log.status}</Badge></td>
                  <td className="num">{log.tokensIn || log.tokensOut ? `${num(log.tokensIn)} / ${num(log.tokensOut)}` : '—'}</td>
                  <td className="num">{log.audioSeconds ? `${log.audioSeconds.toFixed(1)}s` : '—'}</td>
                  <td className="num">{log.latencyMs != null ? `${num(log.latencyMs)} ms` : '—'}</td>
                  <td className="num">${log.estimatedCostUsd.toFixed(5)}</td>
                </tr>
                {expanded === log.id && (
                  <tr className="adm-log-detail">
                    <td colSpan={9}>
                      <dl className="adm-dl">
                        <dt>Log id</dt>
                        <dd className="mono">{log.id}</dd>
                        <dt>Timestamp</dt>
                        <dd>{new Date(log.createdAt).toLocaleString()}</dd>
                        <dt>Plan</dt>
                        <dd>{log.user?.planTier ?? '—'}</dd>
                        <dt>Message</dt>
                        <dd>{log.errorMessage ?? '—'}</dd>
                      </dl>
                    </td>
                  </tr>
                )}
              </React.Fragment>
            ))}
          </tbody>
        </table>
        {data && <Pager page={data.page} totalPages={data.totalPages} total={data.total} onPage={setPage} />}
      </div>
    </section>
  )
}
