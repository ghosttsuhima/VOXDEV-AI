import React, { useCallback, useEffect, useRef, useState } from 'react'

export const usd = (n: number, digits = 2): string =>
  `$${(n ?? 0).toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: Math.max(digits, n < 1 ? 4 : digits) })}`

export const num = (n: number): string => (n ?? 0).toLocaleString()

export const compact = (n: number): string =>
  Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(n ?? 0)

export function relTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const diff = Date.now() - new Date(iso).getTime()
  const s = Math.round(diff / 1000)
  if (s < 60) return `${Math.max(0, s)}s ago`
  const m = Math.round(s / 60)
  if (m < 60) return `${m}m ago`
  const h = Math.round(m / 60)
  if (h < 48) return `${h}h ago`
  return new Date(iso).toLocaleDateString()
}

export function useAsync<T>(loader: () => Promise<T>, deps: React.DependencyList): {
  data: T | null
  error: string | null
  loading: boolean
  reload: () => Promise<void>
  setData: React.Dispatch<React.SetStateAction<T | null>>
} {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const seq = useRef(0)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(loader, deps)

  const reload = useCallback(async () => {
    const mine = ++seq.current
    setLoading(true)
    try {
      const next = await run()
      if (mine === seq.current) {
        setData(next)
        setError(null)
      }
    } catch (e) {
      if (mine === seq.current) setError(e instanceof Error ? e.message : String(e))
    } finally {
      if (mine === seq.current) setLoading(false)
    }
  }, [run])

  useEffect(() => {
    void reload()
  }, [reload])

  return { data, error, loading, reload, setData }
}

export const Toggle: React.FC<{
  checked: boolean
  onChange: (next: boolean) => void
  disabled?: boolean
  label?: string
}> = ({ checked, onChange, disabled, label }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    disabled={disabled}
    className={`adm-toggle${checked ? ' is-on' : ''}`}
    onClick={() => onChange(!checked)}
  >
    <span />
  </button>
)

export const Badge: React.FC<{ tone?: 'ok' | 'warn' | 'bad' | 'info' | 'muted'; children: React.ReactNode }> = ({
  tone = 'muted',
  children
}) => <span className={`adm-badge adm-badge--${tone}`}>{children}</span>

export const ErrorBox: React.FC<{ message: string | null; onRetry?: () => void }> = ({ message, onRetry }) =>
  message ? (
    <div className="adm-error" role="alert">
      <span>{message}</span>
      {onRetry && (
        <button type="button" className="adm-btn adm-btn--ghost" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  ) : null

export const SectionHeader: React.FC<{ title: string; subtitle?: string; actions?: React.ReactNode }> = ({
  title,
  subtitle,
  actions
}) => (
  <header className="adm-section-head">
    <div>
      <h1>{title}</h1>
      {subtitle && <p>{subtitle}</p>}
    </div>
    {actions && <div className="adm-section-actions">{actions}</div>}
  </header>
)

export const Pager: React.FC<{
  page: number
  totalPages: number
  total: number
  onPage: (page: number) => void
}> = ({ page, totalPages, total, onPage }) => (
  <div className="adm-pager">
    <span>
      {num(total)} result{total === 1 ? '' : 's'} · page {page} of {totalPages}
    </span>
    <div>
      <button type="button" className="adm-btn adm-btn--ghost" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        ‹ Prev
      </button>
      <button
        type="button"
        className="adm-btn adm-btn--ghost"
        disabled={page >= totalPages}
        onClick={() => onPage(page + 1)}
      >
        Next ›
      </button>
    </div>
  </div>
)

export type Toast = { id: number; tone: 'ok' | 'bad'; text: string }

export function useToasts(): { toasts: Toast[]; push: (tone: Toast['tone'], text: string) => void } {
  const [toasts, setToasts] = useState<Toast[]>([])
  const push = useCallback((tone: Toast['tone'], text: string) => {
    const id = Date.now() + Math.random()
    setToasts((t) => [...t, { id, tone, text }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone === 'bad' ? 6000 : 2500)
  }, [])
  return { toasts, push }
}

export const ToastStack: React.FC<{ toasts: Toast[] }> = ({ toasts }) => (
  <div className="adm-toasts" aria-live="polite">
    {toasts.map((t) => (
      <div key={t.id} className={`adm-toast adm-toast--${t.tone}`}>
        {t.text}
      </div>
    ))}
  </div>
)

export type Notify = (tone: Toast['tone'], text: string) => void
