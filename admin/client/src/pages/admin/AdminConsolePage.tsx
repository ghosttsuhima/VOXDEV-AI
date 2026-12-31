import React, { useEffect, useState } from 'react'
import { VoxdevLogo } from '../../components/VoxdevLogo'
import type { CloudUser } from '../../types/electron'
import voxdevMark from '../../assets/voxdev-mark.png'
import { AuditSection } from './AuditSection'
import { LogsSection } from './LogsSection'
import { ModelsSection } from './ModelsSection'
import { OverviewSection } from './OverviewSection'
import { PlansSection } from './PlansSection'
import { SystemSection } from './SystemSection'
import {
  ADMIN_THEMES,
  applyAdminTheme,
  clearAdminTheme,
  readAdminTheme,
  resolveAdminTheme,
  type AdminTheme,
  type ResolvedAdminTheme
} from './theme'
import { ToastStack, useToasts } from './ui'
import { UsersSection } from './UsersSection'
import { VoiceSection } from './VoiceSection'
import './admin.css'

type Tab = 'overview' | 'users' | 'models' | 'plans' | 'voice' | 'system' | 'logs' | 'audit'

const NAV: Array<{ id: Tab; label: string; icon: string }> = [
  { id: 'overview', label: 'Overview', icon: 'M2 13h3V7H2v6Zm4.5 0h3V3h-3v10Zm4.5 0h3V9h-3v4Z' },
  { id: 'users', label: 'Users', icon: 'M8 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm-5 6c0-2.8 2.2-4.5 5-4.5s5 1.7 5 4.5H3Z' },
  { id: 'models', label: 'Models', icon: 'M8 1.5 14 5v6l-6 3.5L2 11V5l6-3.5Zm0 2L4 5.8l4 2.3 4-2.3-4-2.3Z' },
  { id: 'plans', label: 'Plans & quotas', icon: 'M3 2h10v3H3V2Zm0 4.5h10v3H3v-3ZM3 11h10v3H3v-3Z' },
  { id: 'voice', label: 'Voice', icon: 'M8 1a2.5 2.5 0 0 1 2.5 2.5v4a2.5 2.5 0 0 1-5 0v-4A2.5 2.5 0 0 1 8 1Zm-5 6.5h1.5a3.5 3.5 0 0 0 7 0H13a5 5 0 0 1-4.25 4.94V15h-1.5v-2.56A5 5 0 0 1 3 7.5Z' },
  { id: 'system', label: 'System', icon: 'M8 5.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5ZM7 1h2l.4 1.8 1.6.7 1.6-1 1.4 1.4-1 1.6.7 1.6L15 7v2l-1.8.4-.7 1.6 1 1.6-1.4 1.4-1.6-1-1.6.7L9 15H7l-.4-1.8-1.6-.7-1.6 1-1.4-1.4 1-1.6-.7-1.6L1 9V7l1.8-.4.7-1.6-1-1.6 1.4-1.4 1.6 1 1.6-.7L7 1Z' },
  { id: 'logs', label: 'Live logs', icon: 'M2 3h12v1.5H2V3Zm0 4h12v1.5H2V7Zm0 4h8v1.5H2V11Z' },
  { id: 'audit', label: 'Audit trail', icon: 'M8 1.5a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13Zm-.75 3v4.1l3.2 1.9.75-1.25-2.45-1.45V4.5h-1.5Z' }
]

const closeWindow = (): void => {
  window.api?.closeWindow?.()
}

const ThemePicker: React.FC<{ theme: AdminTheme; onChange: (theme: AdminTheme) => void }> = ({ theme, onChange }) => (
  <label className="adm-theme">
    <span>Theme</span>
    <select value={theme} onChange={(e) => onChange(e.target.value as AdminTheme)} aria-label="Admin theme">
      {ADMIN_THEMES.map((item) => (
        <option key={item.id} value={item.id}>
          {item.label}
        </option>
      ))}
    </select>
  </label>
)

const AdminSignIn: React.FC<{
  theme: AdminTheme
  resolvedTheme: ResolvedAdminTheme
  onTheme: (theme: AdminTheme) => void
  onSignedIn: (user: CloudUser) => void
}> = ({ theme, resolvedTheme, onTheme, onSignedIn }) => {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    setError(null)
    if (!email.trim() || !password) {
      setError('Enter the Super Admin email and password.')
      return
    }
    if (!window.electronAPI?.login) {
      setError('Open this console from the VOXDEV AI desktop app.')
      return
    }
    setBusy(true)
    try {
      const res = await window.electronAPI.login({ email: email.trim(), password, rememberMe: true })
      if (!res.success || !res.user) {
        setError(res.error || 'Sign-in failed.')
        return
      }
      if (res.user.role !== 'SUPER_ADMIN') {
        await window.electronAPI.authLogout?.()
        setError('This account is not a Super Admin.')
        return
      }
      onSignedIn(res.user)
    } catch {
      setError('Cannot reach the VOXDEV control plane. Start the server and try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="adm-root adm-center" data-theme={resolvedTheme}>
      <div className="adm-signin-wrap">
        <div className="adm-signin-brand">
          <VoxdevLogo size="lg" showWordmark />
          <p>Super Admin Control Plane</p>
        </div>
        <form className="adm-card adm-denied adm-signin" onSubmit={(e) => void submit(e)}>
          <h2>Sign in to continue</h2>
          <p>Use the control-plane Super Admin account to open this console.</p>
          {error && (
            <div className="adm-error" role="alert">
              {error}
            </div>
          )}
          <label className="adm-stack-field">
            <span>Email</span>
            <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
          </label>
          <label className="adm-stack-field">
            <span>Password</span>
            <input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <div className="adm-card__actions">
            <button type="button" className="adm-btn" onClick={closeWindow}>
              Close window
            </button>
            <button type="submit" className="adm-btn adm-btn--primary" disabled={busy}>
              {busy ? 'Signing in…' : 'Sign in'}
            </button>
          </div>
        </form>
        <ThemePicker theme={theme} onChange={onTheme} />
      </div>
    </div>
  )
}

export const AdminConsolePage: React.FC = () => {
  const [me, setMe] = useState<CloudUser | null | undefined>(undefined)
  const [tab, setTab] = useState<Tab>('overview')
  const [theme, setTheme] = useState<AdminTheme>(() => readAdminTheme())
  const [resolvedTheme, setResolvedTheme] = useState<ResolvedAdminTheme>(() => resolveAdminTheme(readAdminTheme()))
  const [navOpen, setNavOpen] = useState(false)
  const { toasts, push } = useToasts()

  useEffect(() => {
    setResolvedTheme(applyAdminTheme(theme))
    if (theme !== 'system') return
    const media = window.matchMedia('(prefers-color-scheme: light)')
    const onChange = (): void => {
      setResolvedTheme(applyAdminTheme('system'))
    }
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [theme])

  useEffect(() => () => clearAdminTheme(), [])

  useEffect(() => {
    void (window.electronAPI?.authSession?.() ?? Promise.resolve(null))
      .then((u) => setMe(u ?? null))
      .catch(() => setMe(null))
  }, [])

  const changeTheme = (next: AdminTheme): void => {
    setTheme(next)
    setResolvedTheme(applyAdminTheme(next))
  }

  if (me === undefined) {
    return (
      <div className="adm-root adm-center" data-theme={resolvedTheme}>
        Checking access…
      </div>
    )
  }

  if (!me) return <AdminSignIn theme={theme} resolvedTheme={resolvedTheme} onTheme={changeTheme} onSignedIn={setMe} />

  if (me.role !== 'SUPER_ADMIN') {
    return (
      <div className="adm-root adm-center" data-theme={resolvedTheme}>
        <div className="adm-card adm-denied">
          <img className="adm-denied__logo" src={voxdevMark} alt="VOXDEV AI" />
          <h2>Super Admin access required</h2>
          <p>Signed in as {me.email}. This console is only available to Super Admin accounts.</p>
          <button type="button" className="adm-btn" onClick={closeWindow}>
            Close window
          </button>
        </div>
      </div>
    )
  }

  const openTab = (next: Tab): void => {
    setTab(next)
    setNavOpen(false)
  }

  return (
    <div className={`adm-root${navOpen ? ' is-nav-open' : ''}`} data-theme={resolvedTheme}>
      <header className="adm-topbar">
        <button type="button" className="adm-icon-btn" aria-label="Open menu" onClick={() => setNavOpen(true)}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
            <path d="M2 4h12v1.4H2V4Zm0 3.3h12v1.4H2V7.3Zm0 3.3h12V12H2v-1.4Z" />
          </svg>
        </button>
        <div className="adm-topbar__brand">
          <img src={voxdevMark} alt="" />
          <strong>VOXDEV AI</strong>
        </div>
        <ThemePicker theme={theme} onChange={changeTheme} />
      </header>

      {navOpen && <button type="button" className="adm-backdrop" aria-label="Close menu" onClick={() => setNavOpen(false)} />}

      <nav className="adm-nav">
        <div className="adm-brand">
          <span className="adm-brand__tile">
            <img src={voxdevMark} alt="VOXDEV AI" />
          </span>
          <div className="adm-brand__copy">
            <strong>VOXDEV AI</strong>
            <span>Control Plane</span>
          </div>
        </div>
        {NAV.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`adm-nav__item${tab === item.id ? ' is-active' : ''}`}
            onClick={() => openTab(item.id)}
          >
            <svg width="15" height="15" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
              <path d={item.icon} />
            </svg>
            {item.label}
          </button>
        ))}
        <div className="adm-nav__theme">
          <ThemePicker theme={theme} onChange={changeTheme} />
        </div>
        <div className="adm-nav__footer">
          <span className="adm-avatar">{me.email.charAt(0).toUpperCase()}</span>
          <div>
            <strong>{me.name}</strong>
            <span>{me.email}</span>
          </div>
        </div>
      </nav>
      <main className="adm-main">
        {tab === 'overview' && <OverviewSection />}
        {tab === 'users' && <UsersSection selfId={me.id} notify={push} />}
        {tab === 'models' && <ModelsSection notify={push} />}
        {tab === 'plans' && <PlansSection notify={push} />}
        {tab === 'voice' && <VoiceSection notify={push} />}
        {tab === 'system' && <SystemSection notify={push} />}
        {tab === 'logs' && <LogsSection />}
        {tab === 'audit' && <AuditSection />}
      </main>
      <ToastStack toasts={toasts} />
    </div>
  )
}
