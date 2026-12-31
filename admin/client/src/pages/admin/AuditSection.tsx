import React, { useState } from 'react'
import { adminApi, qs, type Paged } from './api'
import { ErrorBox, Pager, relTime, SectionHeader, useAsync } from './ui'

type AuditEntry = {
  id: string
  action: string
  targetType: string
  targetId: string | null
  changes: unknown
  createdAt: string
  actor: { id: string; email: string; name: string }
}

export const AuditSection: React.FC = () => {
  const [page, setPage] = useState(1)
  const { data, error, reload } = useAsync(
    () => adminApi.get<Paged<AuditEntry>>(`/audit${qs({ page, pageSize: 30 })}`),
    [page]
  )
  return (
    <section>
      <SectionHeader title="Audit trail" subtitle="Every change made from this console, with before → after values." />
      <ErrorBox message={error} onRetry={() => void reload()} />
      <div className="adm-card adm-card--flush">
        <table className="adm-table adm-table--compact">
          <thead>
            <tr>
              <th>When</th>
              <th>Admin</th>
              <th>Action</th>
              <th>Target</th>
              <th>Changes</th>
            </tr>
          </thead>
          <tbody>
            {data?.items.length === 0 && (
              <tr>
                <td colSpan={5} className="adm-empty">No admin changes recorded yet.</td>
              </tr>
            )}
            {data?.items.map((a) => (
              <tr key={a.id}>
                <td title={new Date(a.createdAt).toLocaleString()}>{relTime(a.createdAt)}</td>
                <td>{a.actor.email}</td>
                <td className="mono">{a.action}</td>
                <td className="mono">
                  {a.targetType}
                  {a.targetId ? ` · ${a.targetId}` : ''}
                </td>
                <td>
                  <pre className="adm-json">{a.changes ? JSON.stringify(a.changes, null, 1) : '—'}</pre>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {data && <Pager page={data.page} totalPages={data.totalPages} total={data.total} onPage={setPage} />}
      </div>
    </section>
  )
}
