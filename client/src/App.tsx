import React, { useEffect, useState } from 'react'
import { LoginPage } from './pages/LoginPage'
import { WorkspacePage } from './pages/WorkspacePage'
import { IdeWindowPage } from './pages/IdeWindowPage'
import { ConfirmHost } from './components/ChatExtras'
import { startSettingsSync } from './lib/appearance'
import { rememberAccount, useSettings } from './lib/appBehavior'

interface AuthUser {
  id: string
  name: string
  email: string
}

export const App: React.FC = () => {
  const [user, setUser] = useState<AuthUser | null>(null)
  const settings = useSettings()
  const ideParams = new URLSearchParams(window.location.search)

  useEffect(() => startSettingsSync(), [])

  const page =
    ideParams.get('view') === 'ide' ? (
      <IdeWindowPage
        folderName={ideParams.get('folder') ?? ''}
        folderPath={ideParams.get('path') ?? ''}
        settings={settings}
      />
    ) : !user ? (
      <LoginPage
        onLoginSuccess={(loggedInUser) => {
          rememberAccount(loggedInUser)
          setUser(loggedInUser)
        }}
      />
    ) : (
      <WorkspacePage
        user={user}
        settings={settings}
        onSignOut={() => {
          rememberAccount(null)
          setUser(null)
        }}
        onSendMessage={(payload) => {
          console.log('Prompt submitted:', payload)
        }}
      />
    )

  return (
    <>
      {page}
      <ConfirmHost />
    </>
  )
}

export default App
