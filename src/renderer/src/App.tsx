import React, { useEffect, useState } from 'react'
import { LoginPage } from './pages/LoginPage'
import { WorkspacePage } from './pages/WorkspacePage'
import { IdeWindowPage } from './pages/IdeWindowPage'
import { DEFAULT_SETTINGS, type AppSettings } from './components/SettingsModal'

interface AuthUser {
  id: string
  name: string
  email: string
}

export const App: React.FC = () => {
  const [user, setUser] = useState<AuthUser | null>(null)
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS)
  const ideParams = new URLSearchParams(window.location.search)

  useEffect(() => {
    const root = document.documentElement
    root.style.setProperty('--vox-font-size', `${settings.fontSize}px`)
    root.style.setProperty('--vox-accent', settings.accent)
  }, [settings])

  if (ideParams.get('view') === 'ide') {
    return (
      <IdeWindowPage
        folderName={ideParams.get('folder') ?? ''}
        folderPath={ideParams.get('path') ?? ''}
      />
    )
  }

  if (!user) {
    return <LoginPage onLoginSuccess={(loggedInUser) => setUser(loggedInUser)} />
  }

  return (
    <WorkspacePage
      user={user}
      settings={settings}
      onUpdateSettings={setSettings}
      onSignOut={() => setUser(null)}
      onSendMessage={(payload) => {
        console.log('Prompt submitted:', payload)
      }}
    />
  )
}

export default App
