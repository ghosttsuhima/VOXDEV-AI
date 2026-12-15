import { readFileSync, writeFileSync } from 'fs'

function patchWorkspace(src) {
  // Narrow UI provider type; keep backend openrouter out of agents/key UI.
  src = src.replace(
    `type AgentProvider = 'groq' | 'google' | 'openrouter'
type CenterChatMessage = { role: 'user' | 'assistant' | 'note'; text: string }
type AgentLabelMap = { groq: string; google: string; openrouter: string }

const DEFAULT_AGENT_LABELS: AgentLabelMap = {
  groq: 'Groq',
  google: 'Google',
  openrouter: 'OpenRouter'
}`,
    `type AgentProvider = 'groq' | 'google'
type CenterChatMessage = { role: 'user' | 'assistant' | 'note'; text: string }
type AgentLabelMap = { groq: string; google: string }

const DEFAULT_AGENT_LABELS: AgentLabelMap = {
  groq: 'Groq',
  google: 'Google'
}

const toUiProvider = (p: string | undefined | null): AgentProvider =>
  p === 'google' ? 'google' : 'groq'`
  )

  // Remove hasOpenRouterKey state if present
  src = src.replace(
    `  const [hasOpenRouterKey, setHasOpenRouterKey] = useState(false)
  const [agentLabels, setAgentLabels] = useState<AgentLabelMap>(DEFAULT_AGENT_LABELS)`,
    `  const [agentLabels, setAgentLabels] = useState<AgentLabelMap>(DEFAULT_AGENT_LABELS)`
  )

  src = src.replace(
    `  const hasKeyFor = (p: AgentProvider): boolean =>
    p === 'groq' ? hasGroqKey : p === 'google' ? hasGoogleKey : hasOpenRouterKey
  const hasActiveKey = hasKeyFor(provider)
  const agentName = (p: AgentProvider, labels: AgentLabelMap = agentLabels): string =>
    labels[p] || DEFAULT_AGENT_LABELS[p]

  const applyAgentLabels = (labels?: Partial<AgentLabelMap> | null): AgentLabelMap => {
    const next: AgentLabelMap = {
      groq: labels?.groq?.trim() || DEFAULT_AGENT_LABELS.groq,
      google: labels?.google?.trim() || DEFAULT_AGENT_LABELS.google,
      openrouter: labels?.openrouter?.trim() || DEFAULT_AGENT_LABELS.openrouter
    }
    setAgentLabels(next)
    return next
  }

  // Composer agents list: collapsed names only. Backend picks the default model.
  const agentChoices: Array<{
    id: string
    provider: AgentProvider
    configured: boolean
  }> = [
    { id: agentName('groq'), provider: 'groq', configured: hasGroqKey },
    { id: agentName('google'), provider: 'google', configured: hasGoogleKey },
    { id: agentName('openrouter'), provider: 'openrouter', configured: hasOpenRouterKey }
  ]`,
    `  const hasKeyFor = (p: AgentProvider): boolean =>
    p === 'groq' ? hasGroqKey : hasGoogleKey
  const hasActiveKey = hasKeyFor(provider)
  const agentName = (p: AgentProvider, labels: AgentLabelMap = agentLabels): string =>
    labels[p] || DEFAULT_AGENT_LABELS[p]

  const applyAgentLabels = (labels?: Partial<AgentLabelMap> | null): AgentLabelMap => {
    const next: AgentLabelMap = {
      groq: labels?.groq?.trim() || DEFAULT_AGENT_LABELS.groq,
      google: labels?.google?.trim() || DEFAULT_AGENT_LABELS.google
    }
    setAgentLabels(next)
    return next
  }

  // Composer agents list: Groq + Google only (OpenRouter backend kept, UI hidden for now).
  const agentChoices: Array<{
    id: string
    provider: AgentProvider
    configured: boolean
  }> = [
    { id: agentName('groq'), provider: 'groq', configured: hasGroqKey },
    { id: agentName('google'), provider: 'google', configured: hasGoogleKey }
  ]`
  )

  // Soften applyKeyFlags / applySnapshot openrouter refs
  src = src.replace(
    `  const applyKeyFlags = (snap: {
    hasGroqKey: boolean
    hasGoogleKey: boolean
    hasOpenRouterKey?: boolean
    agentLabels?: Partial<AgentLabelMap>
  }): void => {
    setHasGroqKey(snap.hasGroqKey)
    setHasGoogleKey(snap.hasGoogleKey)
    setHasOpenRouterKey(!!snap.hasOpenRouterKey)
    if (snap.agentLabels) applyAgentLabels(snap.agentLabels)
  }`,
    `  const applyKeyFlags = (snap: {
    hasGroqKey: boolean
    hasGoogleKey: boolean
    agentLabels?: Partial<AgentLabelMap>
  }): void => {
    setHasGroqKey(snap.hasGroqKey)
    setHasGoogleKey(snap.hasGoogleKey)
    if (snap.agentLabels) applyAgentLabels(snap.agentLabels)
  }`
  )

  src = src.replace(
    `    const known = [agentName('groq'), agentName('google'), agentName('openrouter'), 'Auto']`,
    `    const known = [agentName('groq'), agentName('google'), 'Auto']`
  )

  src = src.replace(
    `  const applySnapshot = (
    snap: {
      provider: AgentProvider
      model: string
      hasApiKey: boolean
      hasGroqKey: boolean
      hasGoogleKey: boolean
      hasOpenRouterKey?: boolean
      agentLabels?: Partial<AgentLabelMap>
    },
    opts?: { revealKeyForm?: boolean }
  ): void => {
    setProvider(snap.provider)
    applyKeyFlags(snap)
    const labels = applyAgentLabels(snap.agentLabels)
    const activeHasKey =
      snap.provider === 'groq'
        ? snap.hasGroqKey
        : snap.provider === 'google'
          ? snap.hasGoogleKey
          : !!snap.hasOpenRouterKey
    if (opts?.revealKeyForm) setShowKeyForm(true)
    else setShowKeyForm(!activeHasKey)
    setSelectedModel(agentName(snap.provider, labels))
    setLabelDraft(agentName(snap.provider, labels))
  }`,
    `  const applySnapshot = (
    snap: {
      provider: string
      model: string
      hasApiKey: boolean
      hasGroqKey: boolean
      hasGoogleKey: boolean
      agentLabels?: Partial<AgentLabelMap>
    },
    opts?: { revealKeyForm?: boolean }
  ): void => {
    const uiProvider = toUiProvider(snap.provider)
    setProvider(uiProvider)
    applyKeyFlags(snap)
    const labels = applyAgentLabels(snap.agentLabels)
    const activeHasKey = uiProvider === 'groq' ? snap.hasGroqKey : snap.hasGoogleKey
    if (opts?.revealKeyForm) setShowKeyForm(true)
    else setShowKeyForm(!activeHasKey)
    setSelectedModel(agentName(uiProvider, labels))
    setLabelDraft(agentName(uiProvider, labels))
  }`
  )

  // selectProvider openrouter branches
  src = src.replace(
    `      if (opts?.fromKeyForm) setShowKeyForm(true)
      else {
        const activeHas =
          snap.provider === 'groq'
            ? snap.hasGroqKey
            : snap.provider === 'google'
              ? snap.hasGoogleKey
              : !!snap.hasOpenRouterKey
        setShowKeyForm(!activeHas)
      }
      setSelectedModel(agentName(snap.provider, labels))
      setLabelDraft(agentName(snap.provider, labels))`,
    `      const uiProvider = toUiProvider(snap.provider)
      setProvider(uiProvider)
      if (opts?.fromKeyForm) setShowKeyForm(true)
      else {
        const activeHas = uiProvider === 'groq' ? snap.hasGroqKey : snap.hasGoogleKey
        setShowKeyForm(!activeHas)
      }
      setSelectedModel(agentName(uiProvider, labels))
      setLabelDraft(agentName(uiProvider, labels))`
  )

  // saveProviderKey body
  src = src.replace(
    `      const result = await window.electronAPI.aiSettingsSetKey({ key, provider })
      if (!result?.ok) {
        setMessages((current) => [
          ...current,
          {
            role: 'note',
            text: \`Save failed\${result?.error ? \`: \${result.error}\` : ''}. Try again.\`
          }
        ])
        return
      }
      const snap = await window.electronAPI.aiSettingsGet?.()
      const groqSaved = result.hasGroqKey ?? snap?.hasGroqKey ?? provider === 'groq'
      const googleSaved = result.hasGoogleKey ?? snap?.hasGoogleKey ?? provider === 'google'
      const openRouterSaved =
        result.hasOpenRouterKey ?? snap?.hasOpenRouterKey ?? provider === 'openrouter'
      setHasGroqKey(!!groqSaved)
      setHasGoogleKey(!!googleSaved)
      setHasOpenRouterKey(!!openRouterSaved)
      if (snap) {
        setProvider(snap.provider)
        setSelectedModel(agentName(snap.provider))
      }
      setShowKeyForm(false)
      setKeyDraft('')
      if (keyInputRef.current) keyInputRef.current.value = ''
      const savedCount = [groqSaved, googleSaved, openRouterSaved].filter(Boolean).length
      const flash =
        savedCount >= 2
          ? \`Add / update API key · \${savedCount} saved\`
          : \`Add / update API key · \${agentName(provider)} saved\`
      flashKeySaved(flash)`,
    `      const agentLabel = (labelDraft || agentName(provider)).trim() || agentName(provider)
      const result = await window.electronAPI.aiSettingsSetKey({ key, provider, agentLabel })
      if (!result?.ok) {
        setMessages((current) => [
          ...current,
          {
            role: 'note',
            text: \`Save failed\${result?.error ? \`: \${result.error}\` : ''}. Try again.\`
          }
        ])
        return
      }
      const snap = await window.electronAPI.aiSettingsGet?.()
      const groqSaved = result.hasGroqKey ?? snap?.hasGroqKey ?? provider === 'groq'
      const googleSaved = result.hasGoogleKey ?? snap?.hasGoogleKey ?? provider === 'google'
      setHasGroqKey(!!groqSaved)
      setHasGoogleKey(!!googleSaved)
      const labels = applyAgentLabels(result.agentLabels ?? snap?.agentLabels)
      const uiProvider = toUiProvider(result.provider ?? snap?.provider ?? provider)
      setProvider(uiProvider)
      setSelectedModel(agentName(uiProvider, labels))
      setLabelDraft(agentName(uiProvider, labels))
      setShowKeyForm(false)
      setKeyDraft('')
      if (keyInputRef.current) keyInputRef.current.value = ''
      const savedCount = [groqSaved, googleSaved].filter(Boolean).length
      const flash =
        savedCount >= 2
          ? \`Add / update API key · \${savedCount} saved\`
          : \`Add / update API key · \${agentName(uiProvider, labels)} saved\`
      flashKeySaved(flash)`
  )

  src = src.replace(
    `      const result = await window.electronAPI.aiSettingsClearKey({ provider })
      setHasGroqKey(provider === 'groq' ? false : !!result?.hasGroqKey)
      setHasGoogleKey(provider === 'google' ? false : !!result?.hasGoogleKey)
      setHasOpenRouterKey(provider === 'openrouter' ? false : !!result?.hasOpenRouterKey)
      setShowKeyForm(true)
      setKeyDraft('')
      if (keyInputRef.current) keyInputRef.current.value = ''
      const cleared = agentName(provider)
      const keptParts: string[] = []
      if (provider !== 'groq' && result?.hasGroqKey) keptParts.push('Groq')
      if (provider !== 'google' && result?.hasGoogleKey) keptParts.push('Google')
      if (provider !== 'openrouter' && result?.hasOpenRouterKey) keptParts.push('OpenRouter')
      const kept = keptParts.length ? \` \${keptParts.join(' + ')} still saved.\` : ''`,
    `      const result = await window.electronAPI.aiSettingsClearKey({ provider })
      setHasGroqKey(provider === 'groq' ? false : !!result?.hasGroqKey)
      setHasGoogleKey(provider === 'google' ? false : !!result?.hasGoogleKey)
      if (result?.agentLabels) applyAgentLabels(result.agentLabels)
      setShowKeyForm(true)
      setKeyDraft('')
      setLabelDraft(agentName(provider))
      if (keyInputRef.current) keyInputRef.current.value = ''
      const cleared = agentName(provider)
      const keptParts: string[] = []
      if (provider !== 'groq' && result?.hasGroqKey) keptParts.push(agentName('groq'))
      if (provider !== 'google' && result?.hasGoogleKey) keptParts.push(agentName('google'))
      const kept = keptParts.length ? \` \${keptParts.join(' + ')} still saved.\` : ''`
  )

  // Key form UI: remove OpenRouter button + add agent name field
  src = src.replace(
    `                      <p>
                        Paste your key <em>here on the home chat</em> (not in coordinator chat). Saving one
                        provider never removes the other. Encrypted in userData/ai-settings and mirrored to
                        gitignored <code>.voxdev/secrets</code>. Groq: console.groq.com/keys · Google:
                        aistudio.google.com/api-keys · OpenRouter: openrouter.ai/settings/keys
                      </p>
                      <div className="ide-center-keyform__providers">
                        <button
                          type="button"
                          className={provider === 'groq' ? 'is-active' : ''}
                          onClick={() => void selectProvider('groq', { fromKeyForm: true })}
                        >
                          Groq {hasGroqKey ? '✓' : ''}
                        </button>
                        <button
                          type="button"
                          className={provider === 'google' ? 'is-active' : ''}
                          onClick={() => void selectProvider('google', { fromKeyForm: true })}
                        >
                          Google {hasGoogleKey ? '✓' : ''}
                        </button>
                        <button
                          type="button"
                          className={provider === 'openrouter' ? 'is-active' : ''}
                          onClick={() => void selectProvider('openrouter', { fromKeyForm: true })}
                        >
                          OpenRouter {hasOpenRouterKey ? '✓' : ''}
                        </button>
                      </div>
                      <input
                        id="ide-home-api-key"
                        ref={keyInputRef}
                        type="password"
                        autoComplete="off"
                        spellCheck={false}
                        placeholder={
                          provider === 'groq'
                            ? 'gsk_…'
                            : provider === 'google'
                              ? 'AIza…'
                              : 'sk-or-…'
                        }
                        value={keyDraft}
                        onChange={(event) => setKeyDraft(event.target.value)}
                        onInput={(event) => setKeyDraft((event.target as HTMLInputElement).value)}
                        onPaste={(event) => {
                          const pasted = event.clipboardData.getData('text')
                          if (pasted) {
                            event.preventDefault()
                            setKeyDraft(pasted.trim())
                          }
                        }}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault()
                            void saveProviderKey()
                          }
                        }}
                      />`,
    `                      <p>
                        Paste your key <em>here on the home chat</em> (not in coordinator chat). Saving one
                        provider never removes the other. Set an agent name for the composer list.
                        Encrypted in userData/ai-settings and mirrored to gitignored{' '}
                        <code>.voxdev/secrets</code>. Groq: console.groq.com/keys · Google:
                        aistudio.google.com/api-keys
                      </p>
                      <div className="ide-center-keyform__providers">
                        <button
                          type="button"
                          className={provider === 'groq' ? 'is-active' : ''}
                          onClick={() => void selectProvider('groq', { fromKeyForm: true })}
                        >
                          Groq {hasGroqKey ? '✓' : ''}
                        </button>
                        <button
                          type="button"
                          className={provider === 'google' ? 'is-active' : ''}
                          onClick={() => void selectProvider('google', { fromKeyForm: true })}
                        >
                          Google {hasGoogleKey ? '✓' : ''}
                        </button>
                      </div>
                      <label className="ide-center-keyform__label" htmlFor="ide-home-agent-name">
                        Agent name
                      </label>
                      <input
                        id="ide-home-agent-name"
                        type="text"
                        autoComplete="off"
                        spellCheck={false}
                        maxLength={40}
                        placeholder={DEFAULT_AGENT_LABELS[provider]}
                        value={labelDraft}
                        onChange={(event) => setLabelDraft(event.target.value)}
                      />
                      <label className="ide-center-keyform__label" htmlFor="ide-home-api-key">
                        API key
                      </label>
                      <input
                        id="ide-home-api-key"
                        ref={keyInputRef}
                        type="password"
                        autoComplete="off"
                        spellCheck={false}
                        placeholder={provider === 'groq' ? 'gsk_…' : 'AIza…'}
                        value={keyDraft}
                        onChange={(event) => setKeyDraft(event.target.value)}
                        onInput={(event) => setKeyDraft((event.target as HTMLInputElement).value)}
                        onPaste={(event) => {
                          const pasted = event.clipboardData.getData('text')
                          if (pasted) {
                            event.preventDefault()
                            setKeyDraft(pasted.trim())
                          }
                        }}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault()
                            void saveProviderKey()
                          }
                        }}
                      />`
  )

  return src
}

{
  const file = 'src/renderer/src/pages/WorkspacePage.tsx'
  const next = patchWorkspace(readFileSync(file, 'utf8'))
  writeFileSync(file, next)
  console.log('patched', file)
}
