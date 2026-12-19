import React, { useEffect, useState } from 'react'
import { LoginPage } from './pages/LoginPage'
import { WorkspacePage } from './pages/WorkspacePage'
import { IdeWindowPage } from './pages/IdeWindowPage'
import { type AppSettings } from './components/SettingsModal'
import { applyAppearance, loadSettings, saveSettings } from './lib/appearance'

interface AuthUser {
  id: string
  name: string
  email: string
}

const SESSION_KEY = 'voxdev.session'

function loadSession(): AuthUser | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as AuthUser
    if (parsed?.id && parsed?.name && parsed?.email) return parsed
  } catch {
    /* ignore invalid session */
  }
  return null
}

function saveSession(user: AuthUser | null): void {
  if (!user) {
    localStorage.removeItem(SESSION_KEY)
    return
  }
  localStorage.setItem(SESSION_KEY, JSON.stringify(user))
}

export const App: React.FC = () => {
  const [user, setUser] = useState<AuthUser | null>(() => loadSession())
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings())
  const ideParams = new URLSearchParams(window.location.search)

  useEffect(() => {
    applyAppearance(settings)
    saveSettings(settings)
  }, [settings])

  useEffect(() => {
    const onStorage = (event: StorageEvent): void => {
      if (event.key === 'voxdev.settings') setSettings(loadSettings())
    }
    const onScheme = (): void => applyAppearance(settings)
    window.addEventListener('storage', onStorage)
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    media.addEventListener('change', onScheme)
    return () => {
      window.removeEventListener('storage', onStorage)
      media.removeEventListener('change', onScheme)
    }
  }, [settings])

  if (ideParams.get('view') === 'ide') {
    return (
      <IdeWindowPage
        folderName={ideParams.get('folder') ?? ''}
        folderPath={ideParams.get('path') ?? ''}
        settings={settings}
        onUpdateSettings={setSettings}
      />
    )
  }

  if (!user) {
    return (
      <LoginPage
        onLoginSuccess={(loggedInUser) => {
          saveSession(loggedInUser)
          setUser(loggedInUser)
        }}
      />
    )
  }

  return (
    <WorkspacePage
      user={user}
      settings={settings}
      onUpdateSettings={setSettings}
      onSignOut={() => {
        saveSession(null)
        setUser(null)
      }}
      onSendMessage={(payload) => {
        console.log('Prompt submitted:', payload)
      }}
    />
  )
}

export default App
