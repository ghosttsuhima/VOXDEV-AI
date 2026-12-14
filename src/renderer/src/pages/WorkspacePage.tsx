import React, { useEffect, useRef, useState } from 'react'
import './WorkspacePage.css'
import voxdevLogo from '../assets/voxdev-mark.png'
import { TopMenuBar } from '../components/TopMenuBar'
import { ChatFilterMenu } from '../components/ChatFilterMenu'
import { WorkspacePickerPopover } from '../components/WorkspacePickerPopover'
import { CustomizeView } from '../components/CustomizeView'
import { AutomationsView } from '../components/AutomationsView'
import { RightFilesPanel } from '../components/RightFilesPanel'
import { SettingsModal, type AppSettings } from '../components/SettingsModal'

type NavTab = 'new-chat' | 'automations' | 'customize'
type CenterChatMessage = { role: 'user' | 'assistant' | 'note'; text: string }

interface WorkspaceUser {
  id: string
  name: string
  email: string
}

interface WorkspacePageProps {
  user: WorkspaceUser
  settings: AppSettings
  onUpdateSettings: (settings: AppSettings) => void
  onSignOut: () => void
  onSendMessage?: (payload: {
    prompt: string
    project: string
    branch: string
    target: string
    model: string
  }) => void
}

export const WorkspacePage: React.FC<WorkspacePageProps> = ({
  user,
  settings,
  onUpdateSettings,
  onSignOut,
  onSendMessage
}) => {
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [activeNav, setActiveNav] = useState<NavTab>('new-chat')
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [rightPanelOpen, setRightPanelOpen] = useState(false)

  const [prompt, setPrompt] = useState('')
  const [selectedProject, setSelectedProject] = useState('inventory-management')
  const [selectedBranch, setSelectedBranch] = useState('main')
  const [selectedTarget, setSelectedTarget] = useState('This Computer')
  const [provider, setProvider] = useState<'groq' | 'google'>('groq')
  const [selectedModel, setSelectedModel] = useState('Llama 3.3 70B')
  const [isVoiceActive, setIsVoiceActive] = useState(false)
  const [statusBarVisible, setStatusBarVisible] = useState(true)
  const [layoutMenuOpen, setLayoutMenuOpen] = useState(false)
  const [splitMode, setSplitMode] = useState<'none' | 'down' | 'right'>('none')
  const [messages, setMessages] = useState<CenterChatMessage[]>([])
  const [chatBusy, setChatBusy] = useState(false)
  const [hasGroqKey, setHasGroqKey] = useState(false)
  const [hasGoogleKey, setHasGoogleKey] = useState(false)
  const [showKeyForm, setShowKeyForm] = useState(false)
  const [keyDraft, setKeyDraft] = useState('')
  const [keySaveBusy, setKeySaveBusy] = useState(false)
  const keyInputRef = useRef<HTMLInputElement | null>(null)
  const chatBusyRef = useRef(false)
  const messagesEndRef = useRef<HTMLDivElement | null>(null)

  const [openDropdown, setOpenDropdown] = useState<
    'project' | 'branch' | 'target' | 'model' | null
  >(null)

  const projects = ['inventory-management', 'VOXDEV-AI', 'backend-api']
  const branches = ['main', 'develop', 'feat/ui-panel']
  const targets = ['This Computer', 'Remote SSH', 'Cloud Sandbox']
  const [remoteModels, setRemoteModels] = useState<
    Array<{ id: string; label: string; provider: 'groq' | 'google' }>
  >([])
  const hasActiveKey = provider === 'groq' ? hasGroqKey : hasGoogleKey

  const fallbackCatalog: Array<{ id: string; label: string; provider: 'groq' | 'google' }> = [
    ...(hasGroqKey
      ? [
          {
            id: 'openai/gpt-oss-120b',
            label: 'openai/gpt-oss-120b',
            provider: 'groq' as const
          },
          {
            id: 'openai/gpt-oss-20b',
            label: 'openai/gpt-oss-20b',
            provider: 'groq' as const
          }
        ]
      : []),
    ...(hasGoogleKey
      ? [
          {
            id: 'gemini-3.5-flash-lite',
            label: 'gemini-3.5-flash-lite',
            provider: 'google' as const
          },
          {
            id: 'gemini-3.1-flash-lite',
            label: 'gemini-3.1-flash-lite',
            provider: 'google' as const
          },
          {
            id: 'gemini-3-flash-preview',
            label: 'gemini-3-flash-preview',
            provider: 'google' as const
          }
        ]
      : [])
  ]

  // Same composer dropdown: every model from every saved provider API.
  const modelCatalog =
    remoteModels.filter((m) => (m.provider === 'groq' ? hasGroqKey : hasGoogleKey)).length > 0
      ? remoteModels.filter((m) => (m.provider === 'groq' ? hasGroqKey : hasGoogleKey))
      : fallbackCatalog

  const groqCatalog = modelCatalog.filter((m) => m.provider === 'groq')
  const googleCatalog = modelCatalog.filter((m) => m.provider === 'google')

  const selectedModelLabel = (() => {
    const hit = modelCatalog.find((m) => m.id === selectedModel && m.provider === provider)
    if (hit) return `${provider === 'groq' ? 'Groq' : 'Google'} · ${hit.label}`
    return selectedModel
  })()

  const refreshHomeModels = async (): Promise<void> => {
    if (!window.electronAPI?.aiListModels) return
    try {
      const listed = await window.electronAPI.aiListModels()
      setRemoteModels(listed.models ?? [])
      setHasGroqKey(listed.hasGroqKey)
      setHasGoogleKey(listed.hasGoogleKey)
    } catch {
      /* ignore */
    }
  }

  const pickModel = async (item: {
    id: string
    label: string
    provider: 'groq' | 'google'
  }): Promise<void> => {
    setProvider(item.provider)
    setSelectedModel(item.id)
    setOpenDropdown(null)
    const nextHasKey = item.provider === 'groq' ? hasGroqKey : hasGoogleKey
    setShowKeyForm(!nextHasKey)
    if (window.electronAPI?.aiSettingsSetProvider) {
      const snap = await window.electronAPI.aiSettingsSetProvider({ provider: item.provider })
      setHasGroqKey(snap.hasGroqKey)
      setHasGoogleKey(snap.hasGoogleKey)
    }
    void window.electronAPI?.aiSettingsSetModel?.({ model: item.id })
  }

  const resolveChatModel = (label: string): string => {
    if (label.includes('/') || label.startsWith('gemini-')) return label
    if (
      label === 'GPT OSS 120B' ||
      label === 'Llama 3.3 70B' ||
      label === 'Auto' ||
      label === 'Groq Llama 3.3' ||
      label === 'llama-3.3-70b-versatile'
    ) {
      return 'openai/gpt-oss-120b'
    }
    if (
      label === 'Gemini 3.8 Flash' ||
      label === 'Gemini 2.0 Flash' ||
      label === 'Gemini 2.5 Flash' ||
      label === 'Gemini 3.5 Flash-Lite'
    ) {
      return 'gemini-3.5-flash-lite'
    }
    if (label === 'Gemini 2.5 Pro') return 'gemini-2.5-pro'
    return label
  }

  const applySnapshot = (
    snap: {
      provider: 'groq' | 'google'
      model: string
      hasApiKey: boolean
      hasGroqKey: boolean
      hasGoogleKey: boolean
    },
    opts?: { revealKeyForm?: boolean }
  ): void => {
    setProvider(snap.provider)
    setHasGroqKey(snap.hasGroqKey)
    setHasGoogleKey(snap.hasGoogleKey)
    const activeHasKey = snap.provider === 'groq' ? snap.hasGroqKey : snap.hasGoogleKey
    // Daily use: keep key form hidden once a key exists; only auto-open when missing.
    if (opts?.revealKeyForm) setShowKeyForm(true)
    else setShowKeyForm(!activeHasKey)
    if (snap.model?.includes('/') || snap.model?.startsWith('gemini')) {
      setSelectedModel(snap.model)
    } else if (snap.provider === 'groq') setSelectedModel('GPT OSS 120B')
    else if (snap.model.includes('2.5-pro')) setSelectedModel('Gemini 2.5 Pro')
    else if (snap.model.includes('2.5')) setSelectedModel('Gemini 2.5 Flash')
    else setSelectedModel('Gemini 3.8 Flash')
  }

  useEffect(() => {
    let cancelled = false
    const load = async (): Promise<void> => {
      if (!window.electronAPI?.aiSettingsGet) return
      try {
        const snap = await window.electronAPI.aiSettingsGet()
        if (cancelled) return
        applySnapshot(snap)
        if (!cancelled) void refreshHomeModels()
      } catch {
        /* ignore */
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [])

  const selectProvider = async (
    next: 'groq' | 'google',
    opts?: { fromKeyForm?: boolean }
  ): Promise<void> => {
    setProvider(next)
    setSelectedModel(next === 'groq' ? 'GPT OSS 120B' : 'Gemini 3.8 Flash')
    setKeyDraft('')
    if (keyInputRef.current) keyInputRef.current.value = ''
    const nextHasKey = next === 'groq' ? hasGroqKey : hasGoogleKey
    // Key form tabs: stay open while adding. Composer switcher: only open if no key yet.
    if (opts?.fromKeyForm) setShowKeyForm(true)
    else setShowKeyForm(!nextHasKey)
    if (window.electronAPI?.aiSettingsSetProvider) {
      const snap = await window.electronAPI.aiSettingsSetProvider({ provider: next })
      setProvider(snap.provider)
      setHasGroqKey(snap.hasGroqKey)
      setHasGoogleKey(snap.hasGoogleKey)
      if (opts?.fromKeyForm) setShowKeyForm(true)
      else {
        const activeHas = snap.provider === 'groq' ? snap.hasGroqKey : snap.hasGoogleKey
        setShowKeyForm(!activeHas)
      }
      if (snap.provider === 'groq') setSelectedModel('GPT OSS 120B')
      else if (snap.model.includes('2.5-pro')) setSelectedModel('Gemini 2.5 Pro')
      else if (snap.model.includes('2.5')) setSelectedModel('Gemini 2.5 Flash')
      else setSelectedModel('Gemini 3.8 Flash')
    }
  }

  const saveProviderKey = async (): Promise<void> => {
    const fromDom = keyInputRef.current?.value ?? ''
    const key = (fromDom || keyDraft).trim()
    if (!window.electronAPI?.aiSettingsSetKey) {
      setMessages((current) => [
        ...current,
        { role: 'note', text: 'Cannot save key: Electron API missing. Restart the app.' }
      ])
      return
    }
    if (!key) {
      setMessages((current) => [
        ...current,
        {
          role: 'note',
          text: `Key field is empty. Paste the ${provider === 'groq' ? 'Groq' : 'Google'} API key here, then Save.`
        }
      ])
      keyInputRef.current?.focus()
      return
    }
    if (keySaveBusy) return
    setKeySaveBusy(true)
    try {
      const result = await window.electronAPI.aiSettingsSetKey({ key, provider })
      if (!result?.ok) {
        setMessages((current) => [
          ...current,
          {
            role: 'note',
            text: `Save failed${result?.error ? `: ${result.error}` : ''}. Try again.`
          }
        ])
        return
      }
      const snap = await window.electronAPI.aiSettingsGet?.()
      const groqSaved = result.hasGroqKey ?? snap?.hasGroqKey ?? (provider === 'groq')
      const googleSaved = result.hasGoogleKey ?? snap?.hasGoogleKey ?? (provider === 'google')
      setHasGroqKey(!!groqSaved)
      setHasGoogleKey(!!googleSaved)
      if (snap) {
        setProvider(snap.provider)
        if (snap.provider === 'groq') setSelectedModel('GPT OSS 120B')
        else if (snap.model.includes('2.5-pro')) setSelectedModel('Gemini 2.5 Pro')
        else if (snap.model.includes('2.5')) setSelectedModel('Gemini 2.5 Flash')
        else setSelectedModel('Gemini 3.8 Flash')
      }
      setShowKeyForm(false)
      setKeyDraft('')
      if (keyInputRef.current) keyInputRef.current.value = ''
      const savedLabel = provider === 'groq' ? 'Groq' : 'Google'
      const otherKept =
        provider === 'groq'
          ? googleSaved
            ? ' Google key kept.'
            : ''
          : groqSaved
            ? ' Groq key kept.'
            : ''
      setMessages((current) => [
        ...current,
        {
          role: 'note',
          text: `${savedLabel} API key saved encrypted locally.${otherKept} Switch providers anytime below.`
        }
      ])
    } catch (error) {
      setMessages((current) => [
        ...current,
        {
          role: 'note',
          text: `Save failed: ${error instanceof Error ? error.message : 'unknown error'}`
        }
      ])
    } finally {
      setKeySaveBusy(false)
    }
  }

  const clearProviderKey = async (): Promise<void> => {
    if (!window.electronAPI?.aiSettingsClearKey) return
    try {
      const result = await window.electronAPI.aiSettingsClearKey({ provider })
      setHasGroqKey(provider === 'groq' ? false : !!result?.hasGroqKey)
      setHasGoogleKey(provider === 'google' ? false : !!result?.hasGoogleKey)
      setShowKeyForm(true)
      setKeyDraft('')
      if (keyInputRef.current) keyInputRef.current.value = ''
      const cleared = provider === 'groq' ? 'Groq' : 'Google'
      const kept =
        provider === 'groq'
          ? result?.hasGoogleKey
            ? ' Google key still saved.'
            : ''
          : result?.hasGroqKey
            ? ' Groq key still saved.'
            : ''
      setMessages((current) => [
        ...current,
        { role: 'note', text: `${cleared} API key cleared.${kept}` }
      ])
    } catch (error) {
      setMessages((current) => [
        ...current,
        {
          role: 'note',
          text: `Clear failed: ${error instanceof Error ? error.message : 'unknown error'}`
        }
      ])
    }
  }

  const handleSubmit = (): void => {
    const text = prompt.trim()
    if (!text) return
    onSendMessage?.({
      prompt: text,
      project: selectedProject,
      branch: selectedBranch,
      target: selectedTarget,
      model: selectedModel
    })
    setPrompt('')

    if (chatBusyRef.current) {
      setMessages((current) => [...current, { role: 'note', text: 'Pehla kaam abhi chal raha hai.' }])
      return
    }

    setMessages((current) => [...current, { role: 'user', text }])

    if (!window.electronAPI?.aiAsk) {
      setMessages((current) => [
        ...current,
        { role: 'note', text: 'AI chat needs the Electron app (main process).' }
      ])
      return
    }

    if (!hasActiveKey) {
      setShowKeyForm(true)
      setMessages((current) => [
        ...current,
        {
          role: 'note',
          text: `Paste your ${provider === 'groq' ? 'Groq' : 'Google'} API key in Add API key above (in this app only), then Save.`
        }
      ])
      return
    }

    chatBusyRef.current = true
    setChatBusy(true)
    void (async () => {
      try {
        const result = await window.electronAPI!.aiAsk!({
          question: text,
          file: null,
          model: resolveChatModel(selectedModel),
          provider
        })
        if (!result.ok) {
          if (/api key|auth failed/i.test(result.error)) setShowKeyForm(true)
          setMessages((current) => [...current, { role: 'note', text: result.error }])
          return
        }
        setMessages((current) => [
          ...current,
          { role: 'assistant', text: result.text || '(empty reply)' }
        ])
      } catch (error) {
        setMessages((current) => [
          ...current,
          { role: 'note', text: error instanceof Error ? error.message : String(error) }
        ])
      } finally {
        chatBusyRef.current = false
        setChatBusy(false)
      }
    })()
  }

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages, chatBusy])

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>): void => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSubmit()
    }
  }

  const toggleDropdown = (name: 'project' | 'branch' | 'target' | 'model'): void => {
    setOpenDropdown((prev) => (prev === name ? null : name))
  }

  const onEditInIDE = (): void => {
    void (async () => {
      const requested = {
        folderName: selectedProject,
        folderPath: `C:\\Projects\\${selectedProject}`
      }
      const resolved = window.electronAPI?.ensureWorkspace
        ? await window.electronAPI.ensureWorkspace(requested)
        : requested
      const payload = {
        folderName: resolved.folderName,
        folderPath: resolved.folderPath
      }
      if (window.electronAPI?.openIdeWindow) {
        void window.electronAPI.openIdeWindow(payload)
      } else {
        window.open(
          `?view=ide&folder=${encodeURIComponent(payload.folderName)}&path=${encodeURIComponent(payload.folderPath)}`,
          '_blank'
        )
      }
    })()
  }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const key = event.key.toLowerCase()
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && key === 'n') {
        event.preventDefault()
        onEditInIDE()
      } else if ((event.ctrlKey || event.metaKey) && event.shiftKey && key === 'd') {
        event.preventDefault()
        setSplitMode('down')
      } else if ((event.ctrlKey || event.metaKey) && !event.shiftKey && key === 'd') {
        const target = event.target as HTMLElement | null
        if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return
        event.preventDefault()
        setSplitMode('right')
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [selectedProject])

  return (
    <div
      className="ide-shell"
      onClick={() => {
        if (openDropdown) setOpenDropdown(null)
        if (layoutMenuOpen) setLayoutMenuOpen(false)
      }}
    >
      {/* Top Electron Titlebar */}
      <header className="ide-titlebar">
        <div className="ide-titlebar__left">
          <div className="ide-app-icon" title="Workspace">
            <img src={voxdevLogo} alt="VOXDEV AI" />
          </div>
          <TopMenuBar
            statusBarVisible={statusBarVisible}
            onToggleStatusBar={() => setStatusBarVisible((v) => !v)}
            onMenuAction={(actionId) => {
              if (actionId === 'file:open-ide') onEditInIDE()
              else if (actionId === 'file:settings') setSettingsOpen(true)
              else console.log('Menu action:', actionId)
            }}
          />
        </div>

        <div className="ide-titlebar__controls">
          <button
            type="button"
            aria-label="Minimize"
            onClick={() => window.electronAPI?.windowMinimize?.()}
          >
            <svg width="11" height="11" viewBox="0 0 12 12">
              <line x1="1" y1="6" x2="11" y2="6" stroke="currentColor" strokeWidth="1.2" />
            </svg>
          </button>
          <button
            type="button"
            aria-label="Maximize"
            onClick={() => window.electronAPI?.windowMaximize?.()}
          >
            <svg width="10" height="10" viewBox="0 0 12 12" fill="none">
              <rect x="1.5" y="1.5" width="9" height="9" stroke="currentColor" strokeWidth="1.2" />
            </svg>
          </button>
          <button
            type="button"
            className="ide-close-btn"
            aria-label="Close"
            onClick={() => window.electronAPI?.windowClose?.()}
          >
            <svg width="11" height="11" viewBox="0 0 12 12">
              <path
                d="M2 2L10 10M10 2L2 10"
                stroke="currentColor"
                strokeWidth="1.2"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>
      </header>

      {/* Main Split Body */}
      <div className="ide-body">
        {/* Left Sidebar */}
        {sidebarOpen && (
          <aside className="ide-sidebar">
            <div className="ide-sidebar__top">
              {/* Sidebar Toolbar */}
              <div className="ide-sidebar__toolbar">
                <div className="ide-toolbar-group">
                  <button
                    type="button"
                    className="ide-icon-btn"
                    title="Toggle Sidebar"
                    onClick={() => setSidebarOpen(false)}
                  >
                    <svg width="15" height="15" viewBox="0 0 16 16" fill="none">
                      <rect
                        x="1.5"
                        y="2.5"
                        width="13"
                        height="11"
                        rx="1.5"
                        stroke="currentColor"
                        strokeWidth="1.2"
                      />
                      <line
                        x1="5.5"
                        y1="2.5"
                        x2="5.5"
                        y2="13.5"
                        stroke="currentColor"
                        strokeWidth="1.2"
                      />
                    </svg>
                  </button>
                  <button type="button" className="ide-icon-btn" title="Search">
                    <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
                      <circle cx="7" cy="7" r="4.8" stroke="currentColor" strokeWidth="1.3" />
                      <path
                        d="M10.8 10.8L14 14"
                        stroke="currentColor"
                        strokeWidth="1.3"
                        strokeLinecap="round"
                      />
                    </svg>
                  </button>
                </div>

                <div className="ide-toolbar-group ide-toolbar-group--muted">
                  <button type="button" className="ide-icon-btn" title="Back">
                    <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
                      <path
                        d="M9.5 3.5L5 8L9.5 12.5M5.5 8H13"
                        stroke="currentColor"
                        strokeWidth="1.3"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </button>
                  <button type="button" className="ide-icon-btn" title="Forward">
                    <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
                      <path
                        d="M6.5 3.5L11 8L6.5 12.5M10.5 8H3"
                        stroke="currentColor"
                        strokeWidth="1.3"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </button>
                </div>
              </div>

              {/* Navigation Items */}
              <nav className="ide-nav">
                <button
                  type="button"
                  className={`ide-nav__item ${activeNav === 'new-chat' ? 'is-active' : ''}`}
                  onClick={() => setActiveNav('new-chat')}
                >
                  <svg width="15" height="15" viewBox="0 0 16 16" fill="none">
                    <path
                      d="M2.5 3.5H13.5L9.2 8.4V12.5L6.8 11.2V8.4L2.5 3.5Z"
                      stroke="currentColor"
                      strokeWidth="1.2"
                      strokeLinejoin="round"
                    />
                  </svg>
                  <span>New Chat</span>
                </button>

                <button
                  type="button"
                  className={`ide-nav__item ${activeNav === 'automations' ? 'is-active' : ''}`}
                  onClick={() => setActiveNav('automations')}
                >
                  <svg width="15" height="15" viewBox="0 0 16 16" fill="none">
                    <rect
                      x="3"
                      y="5"
                      width="10"
                      height="7.5"
                      rx="2"
                      stroke="currentColor"
                      strokeWidth="1.2"
                    />
                    <path
                      d="M8 2.5V5M6 8.5H6.01M10 8.5H10.01M1.5 8.5H3M13 8.5H14.5"
                      stroke="currentColor"
                      strokeWidth="1.3"
                      strokeLinecap="round"
                    />
                  </svg>
                  <span>Automations</span>
                </button>

                <button
                  type="button"
                  className={`ide-nav__item ${activeNav === 'customize' ? 'is-active' : ''}`}
                  onClick={() => setActiveNav('customize')}
                >
                  <svg width="15" height="15" viewBox="0 0 16 16" fill="none">
                    <rect
                      x="2.2"
                      y="2.2"
                      width="4.6"
                      height="4.6"
                      rx="1"
                      stroke="currentColor"
                      strokeWidth="1.2"
                    />
                    <rect
                      x="9.2"
                      y="2.2"
                      width="4.6"
                      height="4.6"
                      rx="1"
                      stroke="currentColor"
                      strokeWidth="1.2"
                    />
                    <rect
                      x="2.2"
                      y="9.2"
                      width="4.6"
                      height="4.6"
                      rx="1"
                      stroke="currentColor"
                      strokeWidth="1.2"
                    />
                    <rect
                      x="9.2"
                      y="9.2"
                      width="4.6"
                      height="4.6"
                      rx="1"
                      stroke="currentColor"
                      strokeWidth="1.2"
                    />
                  </svg>
                  <span>Customize</span>
                </button>
              </nav>

              {/* Chats Section Header */}
              <div className="ide-chats-header">
                <span>Chats</span>
                <WorkspacePickerPopover
                  onSelectProject={(repo) => setSelectedProject(repo)}
                  onSelectWorkspace={(ws) => setSelectedTarget(ws)}
                  onUseExisting={() => console.log('Open existing folder dialog')}
                  onNewFolder={() => console.log('Create new folder')}
                />
              </div>
            </div>

            {/* Sidebar Bottom: Getting Started + Footer */}
            <div className="ide-sidebar__bottom">
              <div className="ide-getting-started">
                <div className="ide-getting-started__top">
                  <span>Getting Started</span>
                  <div className="ide-progress-badge">
                    <span>1/3</span>
                    <svg width="14" height="14" viewBox="0 0 16 16">
                      <circle cx="8" cy="8" r="5.5" fill="none" stroke="#2a2a2a" strokeWidth="2" />
                      <circle
                        cx="8"
                        cy="8"
                        r="5.5"
                        fill="none"
                        stroke="#22c55e"
                        strokeWidth="2"
                        strokeDasharray="11.5 35"
                        strokeLinecap="round"
                        transform="rotate(-90 8 8)"
                      />
                    </svg>
                  </div>
                </div>

                <button type="button" className="ide-source-btn">
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
                    <path d="M8 0.5C3.85 0.5 0.5 3.85 0.5 8c0 3.31 2.15 6.12 5.13 7.11.38.07.52-.16.52-.36 0-.18-.01-.77-.01-1.4-2.09.45-2.53-.89-2.53-.89-.34-.87-.83-1.1-.83-1.1-.68-.46.05-.45.05-.45.75.05 1.15.77 1.15.77.67 1.14 1.75.81 2.18.62.07-.48.26-.81.47-1-1.67-.19-3.42-.83-3.42-3.71 0-.82.29-1.49.77-2.02-.08-.19-.33-.96.07-2 0 0 .63-.2 2.06.77.6-.17 1.24-.25 1.88-.25s1.28.08 1.88.25c1.43-.97 2.06-.77 2.06-.77.4 1.04.15 1.81.07 2 .48.53.77 1.2.77 2.02 0 2.89-1.76 3.52-3.43 3.71.27.23.51.69.51 1.39 0 1-.01 1.81-.01 2.06 0 .2.14.43.52.36C13.35 14.12 15.5 11.31 15.5 8c0-4.15-3.35-7.5-7.5-7.5z" />
                  </svg>
                  <span>Connect source control</span>
                </button>
              </div>

              <div className="ide-sidebar__footer">
                <button
                  type="button"
                  className="ide-profile-btn"
                  title={`Signed in as ${user.email} • Click for Settings`}
                  onClick={() => setSettingsOpen(true)}
                >
                  <div className="ide-avatar-basic">{user.email.charAt(0).toUpperCase()}</div>
                  <span className="ide-profile-email">{user.email}</span>
                </button>
                <ChatFilterMenu
                  onFilterChange={(filters) => console.log('Active filters:', filters)}
                  onMarkAllAsRead={() => console.log('Marked all chats as read')}
                />
              </div>
            </div>
          </aside>
        )}

        {/* Main Workspace Canvas */}
        <main className="ide-main">
          {/* Top Bar inside Main Canvas */}
          <div className="ide-main__topbar">
            <div className="ide-main__topbar-left">
              {!sidebarOpen && (
                <button
                  type="button"
                  className="ide-icon-btn"
                  title="Open Sidebar"
                  onClick={() => setSidebarOpen(true)}
                >
                  <svg width="15" height="15" viewBox="0 0 16 16" fill="none">
                    <rect
                      x="1.5"
                      y="2.5"
                      width="13"
                      height="11"
                      rx="1.5"
                      stroke="currentColor"
                      strokeWidth="1.2"
                    />
                    <line
                      x1="5.5"
                      y1="2.5"
                      x2="5.5"
                      y2="13.5"
                      stroke="currentColor"
                      strokeWidth="1.2"
                    />
                  </svg>
                </button>
              )}
            </div>

            <div className="ide-main__topbar-right">
              <div className="ide-layout-anchor" onClick={(e) => e.stopPropagation()}>
                <button
                  type="button"
                  className={`ide-icon-btn ${layoutMenuOpen ? 'is-active' : ''}`}
                  title="Layout"
                  aria-expanded={layoutMenuOpen}
                  onClick={() => setLayoutMenuOpen((open) => !open)}
                >
                  <svg width="15" height="15" viewBox="0 0 16 16" fill="currentColor">
                    <circle cx="3.5" cy="8" r="1.1" />
                    <circle cx="8" cy="8" r="1.1" />
                    <circle cx="12.5" cy="8" r="1.1" />
                  </svg>
                </button>
                {layoutMenuOpen && (
                  <div className="ide-layout-menu" role="menu">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setSplitMode('down')
                        setLayoutMenuOpen(false)
                      }}
                    >
                      <span className="ide-layout-menu__label">
                        <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
                          <rect x="2" y="2" width="12" height="12" rx="1.5" stroke="currentColor" strokeWidth="1.2" />
                          <line x1="2" y1="8" x2="14" y2="8" stroke="currentColor" strokeWidth="1.2" />
                        </svg>
                        Split Down
                      </span>
                      <span>Ctrl+Shift+D</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setSplitMode('right')
                        setLayoutMenuOpen(false)
                      }}
                    >
                      <span className="ide-layout-menu__label">
                        <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
                          <rect x="2" y="2" width="12" height="12" rx="1.5" stroke="currentColor" strokeWidth="1.2" />
                          <line x1="8" y1="2" x2="8" y2="14" stroke="currentColor" strokeWidth="1.2" />
                        </svg>
                        Split Right
                      </span>
                      <span>Ctrl+D</span>
                    </button>
                    <div className="ide-layout-menu__divider" />
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setLayoutMenuOpen(false)
                        onEditInIDE()
                      }}
                    >
                      <span className="ide-layout-menu__label">
                        <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
                          <path
                            d="M3 8H12M9 4.5L12.5 8L9 11.5"
                            stroke="currentColor"
                            strokeWidth="1.3"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                        Edit in IDE
                      </span>
                      <span>Ctrl+Shift+N</span>
                    </button>
                  </div>
                )}
              </div>
              <button
                type="button"
                className={`ide-icon-btn ${rightPanelOpen ? 'is-active' : ''}`}
                title="Toggle Right Panel"
                onClick={() => setRightPanelOpen((prev) => !prev)}
              >
                <svg width="15" height="15" viewBox="0 0 16 16" fill="none">
                  <rect
                    x="1.5"
                    y="2.5"
                    width="13"
                    height="11"
                    rx="1.5"
                    stroke="currentColor"
                    strokeWidth="1.2"
                  />
                  <line
                    x1="10.5"
                    y1="2.5"
                    x2="10.5"
                    y2="13.5"
                    stroke="currentColor"
                    strokeWidth="1.2"
                  />
                </svg>
              </button>
            </div>
          </div>

          {activeNav === 'customize' && <CustomizeView />}
          {activeNav === 'automations' && <AutomationsView />}
          {activeNav === 'new-chat' && (
            <div className={`ide-center-stage ${splitMode === 'none' ? '' : `is-split-${splitMode}`}`}>
              <div className="ide-composer-wrap">
                <div className="ide-center-chat" aria-live="polite">
                  {showKeyForm && (
                    <div className="ide-center-keyform" role="region" aria-label="Add API key">
                      <strong>Add API key</strong>
                      <p>
                        Paste your key <em>here on the home chat</em> (not in coordinator chat). Saving one
                        provider never removes the other. Encrypted in userData/ai-settings and mirrored to
                        gitignored <code>.voxdev/secrets</code>. Groq: console.groq.com/keys · Google:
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
                      />
                      <div className="ide-center-keyform__actions">
                        <button
                          type="button"
                          disabled={keySaveBusy}
                          onClick={(event) => {
                            event.preventDefault()
                            event.stopPropagation()
                            void saveProviderKey()
                          }}
                        >
                          {keySaveBusy ? 'Saving…' : 'Save key'}
                        </button>
                        {hasActiveKey && (
                          <button type="button" onClick={() => void clearProviderKey()}>
                            Clear
                          </button>
                        )}
                        {hasActiveKey && (
                          <button type="button" onClick={() => setShowKeyForm(false)}>
                            Close
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                  {!showKeyForm && (
                    <button
                      type="button"
                      className="ide-center-key-toggle"
                      onClick={() => setShowKeyForm(true)}
                    >
                      {hasGroqKey || hasGoogleKey
                        ? `Add / update API key${hasGroqKey && hasGoogleKey ? ' · both saved' : hasActiveKey ? ' · saved' : ''}`
                        : 'Add API key'}
                    </button>
                  )}
                  {messages.length === 0 && !chatBusy && (
                    <div className="ide-center-chat__empty">
                      Type below — replies from{' '}
                      <strong>{provider === 'groq' ? 'Groq' : 'Google Gemini'}</strong> appear here.
                    </div>
                  )}
                  {messages.map((message, index) => (
                    <div
                      key={`${message.role}-${index}`}
                      className={`ide-center-msg ide-center-msg--${message.role}`}
                    >
                      {message.text}
                    </div>
                  ))}
                  {chatBusy && <div className="ide-center-msg ide-center-msg--note">Thinking…</div>}
                  <div ref={messagesEndRef} />
                </div>
                {/* Context Dropdown Row */}
                <div className="ide-context-row" onClick={(e) => e.stopPropagation()}>
                  {/* Project Dropdown */}
                  <div className="ide-dropdown">
                    <button
                      type="button"
                      className="ide-context-btn ide-context-btn--primary"
                      onClick={() => toggleDropdown('project')}
                    >
                      <span>{selectedProject}</span>
                      <svg width="11" height="11" viewBox="0 0 12 12" fill="none">
                        <path
                          d="M3 4.5L6 7.5L9 4.5"
                          stroke="currentColor"
                          strokeWidth="1.2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </button>
                    {openDropdown === 'project' && (
                      <div className="ide-dropdown__menu">
                        {projects.map((p) => (
                          <button
                            key={p}
                            type="button"
                            className={p === selectedProject ? 'is-selected' : ''}
                            onClick={() => {
                              setSelectedProject(p)
                              setOpenDropdown(null)
                            }}
                          >
                            {p}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Branch Dropdown */}
                  <div className="ide-dropdown">
                    <button
                      type="button"
                      className="ide-context-btn"
                      onClick={() => toggleDropdown('branch')}
                    >
                      <span>{selectedBranch}</span>
                      <svg width="11" height="11" viewBox="0 0 12 12" fill="none">
                        <path
                          d="M3 4.5L6 7.5L9 4.5"
                          stroke="currentColor"
                          strokeWidth="1.2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </button>
                    {openDropdown === 'branch' && (
                      <div className="ide-dropdown__menu">
                        {branches.map((b) => (
                          <button
                            key={b}
                            type="button"
                            className={b === selectedBranch ? 'is-selected' : ''}
                            onClick={() => {
                              setSelectedBranch(b)
                              setOpenDropdown(null)
                            }}
                          >
                            {b}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Target Environment Dropdown */}
                  <div className="ide-dropdown">
                    <button
                      type="button"
                      className="ide-context-btn"
                      onClick={() => toggleDropdown('target')}
                    >
                      <svg width="13" height="13" viewBox="0 0 16 16" fill="none">
                        <rect
                          x="2.5"
                          y="3"
                          width="11"
                          height="7.5"
                          rx="1"
                          stroke="currentColor"
                          strokeWidth="1.2"
                        />
                        <path
                          d="M1 12.5H15"
                          stroke="currentColor"
                          strokeWidth="1.2"
                          strokeLinecap="round"
                        />
                      </svg>
                      <span>{selectedTarget}</span>
                      <svg width="11" height="11" viewBox="0 0 12 12" fill="none">
                        <path
                          d="M3 4.5L6 7.5L9 4.5"
                          stroke="currentColor"
                          strokeWidth="1.2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </button>
                    {openDropdown === 'target' && (
                      <div className="ide-dropdown__menu">
                        {targets.map((t) => (
                          <button
                            key={t}
                            type="button"
                            className={t === selectedTarget ? 'is-selected' : ''}
                            onClick={() => {
                              setSelectedTarget(t)
                              setOpenDropdown(null)
                            }}
                          >
                            {t}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Prompt Box */}
                <div className="ide-prompt-box">
                  <textarea
                    className="ide-prompt-input"
                    placeholder="Plan, Build, / for skills, @ for context"
                    value={prompt}
                    disabled={chatBusy}
                    onChange={(e) => setPrompt(e.target.value)}
                    onKeyDown={handleKeyDown}
                    rows={2}
                  />

                  <div className="ide-prompt-actions">
                    <button type="button" className="ide-add-btn" title="Add Context">
                      <svg width="13" height="13" viewBox="0 0 16 16" fill="none">
                        <path
                          d="M8 3V13M3 8H13"
                          stroke="currentColor"
                          strokeWidth="1.5"
                          strokeLinecap="round"
                        />
                      </svg>
                    </button>

                    <div className="ide-prompt-actions__right" onClick={(e) => e.stopPropagation()}>
                      {/* Unified provider+model picker — same dropdown lists every saved API’s models */}
                      <div className="ide-dropdown">
                        <button
                          type="button"
                          className="ide-model-btn"
                          title="Pick any Groq or Google model (switches provider)"
                          onClick={() => {
                            void refreshHomeModels()
                            toggleDropdown('model')
                          }}
                        >
                          <span>{selectedModelLabel}</span>
                          <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
                            <rect
                              x="4"
                              y="7"
                              width="8"
                              height="6"
                              rx="1.2"
                              stroke="currentColor"
                              strokeWidth="1.2"
                            />
                            <path
                              d="M6 7V5.2C6 4.1 6.9 3.2 8 3.2C9.1 3.2 10 4.1 10 5.2V7"
                              stroke="currentColor"
                              strokeWidth="1.2"
                            />
                          </svg>
                        </button>
                        {openDropdown === 'model' && (
                          <div
                            className="ide-dropdown__menu ide-dropdown__menu--right ide-dropdown__menu--models"
                            role="listbox"
                            aria-label="Models from saved providers"
                          >
                            {!hasGroqKey && !hasGoogleKey && (
                              <div className="ide-model-menu__hint">
                                Add a Groq or Google API key to list models here.
                              </div>
                            )}
                            {groqCatalog.length > 0 && (
                              <div className="ide-model-menu__group">
                                <div className="ide-model-menu__label">Groq</div>
                                {groqCatalog.map((item) => (
                                  <button
                                    key={`groq-${item.id}`}
                                    type="button"
                                    className={
                                      selectedModel === item.id && provider === 'groq'
                                        ? 'is-selected'
                                        : ''
                                    }
                                    onClick={() => void pickModel(item)}
                                  >
                                    {item.label}
                                  </button>
                                ))}
                              </div>
                            )}
                            {googleCatalog.length > 0 && (
                              <div className="ide-model-menu__group">
                                <div className="ide-model-menu__label">Google Gemini</div>
                                {googleCatalog.map((item) => (
                                  <button
                                    key={`google-${item.id}`}
                                    type="button"
                                    className={
                                      selectedModel === item.id && provider === 'google'
                                        ? 'is-selected'
                                        : ''
                                    }
                                    onClick={() => void pickModel(item)}
                                  >
                                    {item.label}
                                  </button>
                                ))}
                              </div>
                            )}
                            {hasGroqKey && groqCatalog.length === 0 && (
                              <div className="ide-model-menu__hint">Loading Groq models…</div>
                            )}
                            {hasGoogleKey && googleCatalog.length === 0 && (
                              <div className="ide-model-menu__hint">Loading Google models…</div>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Mic Icon */}
                      <button
                        type="button"
                        className="ide-mic-btn"
                        title="Voice Dictation"
                        onClick={() => setIsVoiceActive((prev) => !prev)}
                      >
                        <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
                          <rect
                            x="5.8"
                            y="2"
                            width="4.4"
                            height="7.5"
                            rx="2.2"
                            fill="currentColor"
                          />
                          <path
                            d="M3.5 7.5C3.5 10 5.5 11.8 8 11.8C10.5 11.8 12.5 10 12.5 7.5M8 11.8V14"
                            stroke="currentColor"
                            strokeWidth="1.3"
                            strokeLinecap="round"
                          />
                        </svg>
                      </button>

                      {/* White Voice / Submit Action Pill */}
                      <button
                        type="button"
                        className={`ide-voice-pill ${isVoiceActive ? 'is-listening' : ''}`}
                        title={prompt.trim() ? 'Send Prompt' : 'Start Voice Mode'}
                        onClick={() =>
                          prompt.trim() ? handleSubmit() : setIsVoiceActive((v) => !v)
                        }
                      >
                        <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
                          <path
                            d="M3 6.5V9.5M5.5 4.5V11.5M8 3V13M10.5 5V11M13 6.8V9.2"
                            stroke="#111111"
                            strokeWidth="1.5"
                            strokeLinecap="round"
                          />
                        </svg>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Connect Your Repos Pill Button */}
                <div className="ide-below-composer">
                  <button type="button" className="ide-connect-repos-btn">
                    <svg width="15" height="15" viewBox="0 0 16 16" fill="currentColor">
                      <path d="M8 0.5C3.85 0.5 0.5 3.85 0.5 8c0 3.31 2.15 6.12 5.13 7.11.38.07.52-.16.52-.36 0-.18-.01-.77-.01-1.4-2.09.45-2.53-.89-2.53-.89-.34-.87-.83-1.1-.83-1.1-.68-.46.05-.45.05-.45.75.05 1.15.77 1.15.77.67 1.14 1.75.81 2.18.62.07-.48.26-.81.47-1-1.67-.19-3.42-.83-3.42-3.71 0-.82.29-1.49.77-2.02-.08-.19-.33-.96.07-2 0 0 .63-.2 2.06.77.6-.17 1.24-.25 1.88-.25s1.28.08 1.88.25c1.43-.97 2.06-.77 2.06-.77.4 1.04.15 1.81.07 2 .48.53.77 1.2.77 2.02 0 2.89-1.76 3.52-3.43 3.71.27.23.51.69.51 1.39 0 1-.01 1.81-.01 2.06 0 .2.14.43.52.36C13.35 14.12 15.5 11.31 15.5 8c0-4.15-3.35-7.5-7.5-7.5z" />
                    </svg>
                    <span>Connect Your Repos</span>
                  </button>
                </div>
              </div>
              {splitMode !== 'none' && (
                <div className="ide-split-pane">
                  {splitMode === 'down' ? 'Split down' : 'Split right'}
                </div>
              )}
            </div>
          )}
        </main>

        {rightPanelOpen && (
          <RightFilesPanel
            projectPath={`C:\\Projects\\${selectedProject}`}
            onClose={() => setRightPanelOpen(false)}
          />
        )}
      </div>
      <SettingsModal
        isOpen={settingsOpen}
        settings={settings}
        onUpdateSettings={onUpdateSettings}
        onSignOut={onSignOut}
        onClose={() => setSettingsOpen(false)}
      />
    </div>
  )
}

export default WorkspacePage
