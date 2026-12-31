import React, { useEffect, useState } from 'react'
import { adminApi, qs, type AdminUser, type Paged, type PlanTier } from './api'
import { Badge, ErrorBox, num, Pager, relTime, SectionHeader, useAsync, type Notify } from './ui'

type QuotaBucket = { used: number; limit: number; remaining: number }
type UserDetail = {
  user: AdminUser
  quota: { chat: QuotaBucket; proModel: QuotaBucket; voiceSeconds: QuotaBucket; resetsAt: string }
  lifetime: { requests: number; spendUsd: number; tokensIn: number; tokensOut: number }
}

const PLANS: PlanTier[] = ['FREE', 'PRO', 'TEAM']

const QuotaRow: React.FC<{ label: string; b: QuotaBucket; unit?: string }> = ({ label, b, unit = '' }) => {
  const pct = b.limit > 0 ? Math.min(100, (b.used / b.limit) * 100) : b.used > 0 ? 100 : 0
  return (
    <div className="adm-quota">
      <div className="adm-quota__head">
        <span>{label}</span>
        <span>
          {num(b.used)}
          {unit} / {num(b.limit)}
          {unit}
        </span>
      </div>
      <span className={`adm-meter${pct >= 100 ? ' is-full' : ''}`}>
        <span style={{ width: `${pct}%` }} />
      </span>
    </div>
  )
}

const UserDrawer: React.FC<{
  userId: string
  selfId: string | null
  onClose: () => void
  onChanged: () => void
  notify: Notify
}> = ({ userId, selfId, onClose, onChanged, notify }) => {
  const { data, error, reload } = useAsync(() => adminApi.get<UserDetail>(`/users/${userId}`), [userId])
  const [chatBonus, setChatBonus] = useState('0')
  const [voiceBonus, setVoiceBonus] = useState('0')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (data) {
      setChatBonus(String(data.user.customDailyChatBonus))
      setVoiceBonus(String(data.user.customDailyVoiceBonus))
    }
  }, [data])

  const patch = async (body: Partial<AdminUser>, label: string): Promise<void> => {
    setBusy(true)
    try {
      await adminApi.patch(`/users/${userId}`, body)
      notify('ok', label)
      await reload()
      onChanged()
    } catch (e) {
      notify('bad', e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const resetQuota = async (): Promise<void> => {
    setBusy(true)
    try {
      await adminApi.post(`/users/${userId}/reset-quota`)
      notify('ok', "Today's quota cleared")
      await reload()
      onChanged()
    } catch (e) {
      notify('bad', e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const u = data?.user
  const isSelf = u?.id === selfId

  return (
    <aside className="adm-drawer" role="dialog" aria-label="User details">
      <div className="adm-drawer__head">
        <div>
          <h2>{u?.name ?? 'Loading…'}</h2>
          {u && <p className="mono">{u.email}</p>}
        </div>
        <button type="button" className="adm-btn adm-btn--ghost" onClick={onClose}>
          Close
        </button>
      </div>
      <ErrorBox message={error} onRetry={() => void reload()} />
      {u && data && (
        <div className="adm-drawer__body">
          <div className="adm-field-row">
            <label>Plan</label>
            <select
              value={u.planTier}
              disabled={busy}
              onChange={(e) => void patch({ planTier: e.target.value as PlanTier }, `Plan set to ${e.target.value}`)}
            >
              {PLANS.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </div>
          <div className="adm-field-row">
            <label>Status</label>
            <select
              value={u.status}
              disabled={busy || isSelf}
              onChange={(e) =>
                void patch({ status: e.target.value as AdminUser['status'] }, e.target.value === 'SUSPENDED' ? 'User suspended' : 'User re-activated')
              }
            >
              <option>ACTIVE</option>
              <option>SUSPENDED</option>
            </select>
          </div>
          <div className="adm-field-row">
            <label>Role</label>
            <select
              value={u.role}
              disabled={busy || isSelf}
              onChange={(e) => void patch({ role: e.target.value as AdminUser['role'] }, `Role set to ${e.target.value}`)}
            >
              <option>USER</option>
              <option>SUPER_ADMIN</option>
            </select>
          </div>

          <h3>Today's quota</h3>
          <QuotaRow label="Chat requests" b={data.quota.chat} />
          <QuotaRow label="PRO-model requests" b={data.quota.proModel} />
          <QuotaRow label="Voice" b={data.quota.voiceSeconds} unit="s" />
          <p className="adm-muted">Resets {new Date(data.quota.resetsAt).toLocaleString()}</p>
          <button type="button" className="adm-btn" disabled={busy} onClick={() => void resetQuota()}>
            Reset today's quota
          </button>

          <h3>Bonus quota (per day)</h3>
          <div className="adm-inline-form">
            <label>
              Chat bonus
              <input type="number" min={0} value={chatBonus} onChange={(e) => setChatBonus(e.target.value)} />
            </label>
            <label>
              Voice bonus (s)
              <input type="number" min={0} value={voiceBonus} onChange={(e) => setVoiceBonus(e.target.value)} />
            </label>
            <button
              type="button"
              className="adm-btn adm-btn--primary"
              disabled={busy}
              onClick={() =>
                void patch(
                  {
                    customDailyChatBonus: Math.max(0, Math.floor(Number(chatBonus) || 0)),
                    customDailyVoiceBonus: Math.max(0, Math.floor(Number(voiceBonus) || 0))
                  },
                  'Bonus quota saved'
                )
              }
            >
              Save bonus
            </button>
          </div>

          <h3>Lifetime</h3>
          <dl className="adm-dl">
            <dt>Requests</dt>
            <dd>{num(data.lifetime.requests)}</dd>
            <dt>Spend</dt>
            <dd>${data.lifetime.spendUsd.toFixed(4)}</dd>
            <dt>Tokens</dt>
            <dd>
              {num(data.lifetime.tokensIn)} in / {num(data.lifetime.tokensOut)} out
            </dd>
            <dt>Joined</dt>
            <dd>{new Date(u.createdAt).toLocaleString()}</dd>
            <dt>Last active</dt>
            <dd>{relTime(u.lastActiveAt)}</dd>
          </dl>
        </div>
      )}
    </aside>
  )
}

const CreateUserForm: React.FC<{ onCreated: () => void; onCancel: () => void; notify: Notify }> = ({
  onCreated,
  onCancel,
  notify
}) => {
  const [form, setForm] = useState({ email: '', name: '', password: '', planTier: 'FREE' as PlanTier })
  const [busy, setBusy] = useState(false)
  return (
    <form
      className="adm-card adm-inline-form"
      onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
        try {
          await adminApi.post('/users', form)
          notify('ok', `Created ${form.email}`)
          onCreated()
        } catch (err) {
          notify('bad', err instanceof Error ? err.message : String(err))
        } finally {
          setBusy(false)
        }
      }}
    >
      <label>
        Email
        <input type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
      </label>
      <label>
        Name
        <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
      </label>
      <label>
        Temp password
        <input type="text" required minLength={8} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
      </label>
      <label>
        Plan
        <select value={form.planTier} onChange={(e) => setForm({ ...form, planTier: e.target.value as PlanTier })}>
          {PLANS.map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
      </label>
      <button type="submit" className="adm-btn adm-btn--primary" disabled={busy}>
        Create user
      </button>
      <button type="button" className="adm-btn adm-btn--ghost" onClick={onCancel}>
        Cancel
      </button>
    </form>
  )
}

export const UsersSection: React.FC<{ selfId: string | null; notify: Notify }> = ({ selfId, notify }) => {
  const [search, setSearch] = useState('')
  const [debounced, setDebounced] = useState('')
  const [status, setStatus] = useState('')
  const [planTier, setPlanTier] = useState('')
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)

  useEffect(() => {
    const t = setTimeout(() => {
      setDebounced(search.trim())
      setPage(1)
    }, 300)
    return () => clearTimeout(t)
  }, [search])

  const { data, error, loading, reload } = useAsync(
    () => adminApi.get<Paged<AdminUser>>(`/users${qs({ search: debounced, status, planTier, page, pageSize: 25 })}`),
    [debounced, status, planTier, page]
  )

  return (
    <section>
      <SectionHeader
        title="Users"
        subtitle="Search accounts, change plans, suspend abuse and grant bonus quota."
        actions={
          <button type="button" className="adm-btn adm-btn--primary" onClick={() => setCreating((v) => !v)}>
            + New user
          </button>
        }
      />
      {creating && (
        <CreateUserForm
          notify={notify}
          onCancel={() => setCreating(false)}
          onCreated={() => {
            setCreating(false)
            void reload()
          }}
        />
      )}
      <div className="adm-filters">
        <input
          className="adm-search"
          placeholder="Search email or name…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1) }}>
          <option value="">All statuses</option>
          <option value="ACTIVE">Active</option>
          <option value="SUSPENDED">Suspended</option>
        </select>
        <select value={planTier} onChange={(e) => { setPlanTier(e.target.value); setPage(1) }}>
          <option value="">All plans</option>
          {PLANS.map((p) => (
            <option key={p} value={p}>{p}</option>
          ))}
        </select>
        {loading && <span className="adm-muted">Loading…</span>}
      </div>
      <ErrorBox message={error} onRetry={() => void reload()} />
      <div className="adm-card adm-card--flush">
        <table className="adm-table adm-table--hover">
          <thead>
            <tr>
              <th>User</th>
              <th>Plan</th>
              <th>Status</th>
              <th className="num">Chats today</th>
              <th className="num">Bonus</th>
              <th>Last active</th>
              <th>Joined</th>
            </tr>
          </thead>
          <tbody>
            {data?.items.length === 0 && (
              <tr>
                <td colSpan={7} className="adm-empty">No users match these filters.</td>
              </tr>
            )}
            {data?.items.map((u) => (
              <tr key={u.id} onClick={() => setSelected(u.id)} className={selected === u.id ? 'is-selected' : ''}>
                <td>
                  <div className="adm-user-cell">
                    <span className="adm-avatar">{u.email.charAt(0).toUpperCase()}</span>
                    <div>
                      <strong>
                        {u.name} {u.role === 'SUPER_ADMIN' && <Badge tone="info">ADMIN</Badge>}
                      </strong>
                      <span className="mono">{u.email}</span>
                    </div>
                  </div>
                </td>
                <td><Badge tone={u.planTier === 'FREE' ? 'muted' : 'ok'}>{u.planTier}</Badge></td>
                <td><Badge tone={u.status === 'ACTIVE' ? 'ok' : 'bad'}>{u.status}</Badge></td>
                <td className="num">{num(u.chatUsedToday ?? 0)}</td>
                <td className="num">
                  {u.customDailyChatBonus || u.customDailyVoiceBonus
                    ? `+${u.customDailyChatBonus} / +${u.customDailyVoiceBonus}s`
                    : '—'}
                </td>
                <td>{relTime(u.lastActiveAt)}</td>
                <td>{new Date(u.createdAt).toLocaleDateString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {data && <Pager page={data.page} totalPages={data.totalPages} total={data.total} onPage={setPage} />}
      </div>
      {selected && (
        <UserDrawer
          userId={selected}
          selfId={selfId}
          notify={notify}
          onClose={() => setSelected(null)}
          onChanged={() => void reload()}
        />
      )}
    </section>
  )
}
