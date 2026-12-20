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
import { ChatPlainMessage } from '../components/ChatPlainMessage'
import { ChatThinking } from '../components/ChatThinking'
import { ComposerAutoPicker } from '../components/ComposerAutoPicker'
import {
  ComposerContextChips,
  ComposerFileCards,
  ComposerPlusMenu,
  buildComposerQuestion,
  formatComposerShown,
  type ComposerFile,
  type ComposerMcp,
  type ComposerMode
} from '../components/ComposerPlusMenu'
import { VoxdevWave, type VoiceState } from '../components/VoxdevWave'
import { VoiceCaption } from '../components/VoiceCaption'
import { useWakeWord } from '../hooks/useWakeWord'
import { useVoiceMicSession } from '../hooks/useVoiceMicSession'
import { commandFromVoiceTranscript, heardWakeNote, withoutLiveVoiceNotes } from '../lib/voiceStatusNotes'
import { useWordByWordCaption } from '../hooks/useWordByWordCaption'
import { syncComposerTextareaHeight } from '../lib/composerTextarea'
import {
  ensureMicrophoneAccess,
  isSpeaking,
  speakAssistantReply,
  startVoiceDictation,
  stopSpeaking,
  type VoiceListenHandle,
  type VoicePhase
} from '../lib/voiceAssistant'

type NavTab = 'new-chat' | 'automations' | 'customize'
type AgentProvider = 'groq' | 'google' | 'openrouter'
type FileActionPrompt = {
  id: string
  kind: 'write' | 'delete' | 'mkdir' | 'command'
  path: string
  originalContent: string
  proposedContent: string
  isDirectory: boolean
  diffPreview: string
}

type CenterChatMessage = {
  role: 'user' | 'assistant' | 'note' | 'proposal'
  text: string
  workedMs?: number
  fileAction?: FileActionPrompt
}
type AgentLabelMap = { groq: string; google: string; openrouter: string }
type SavedAgentRow = { id: string; name: string; provider: AgentProvider }
type SavedChat = {
  id: string
  title: string
  messages: CenterChatMessage[]
  pinned?: boolean
  unread?: boolean
  renamed?: boolean
}

const orderSavedChats = (list: SavedChat[]): SavedChat[] =>
  [...list].sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)))

const copyConversationText = async (text: string): Promise<boolean> => {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    /* fall through to a textarea copy */
  }
  try {
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.top = '0'
    area.style.left = '-9999px'
    document.body.appendChild(area)
    area.select()
    const ok = document.execCommand('copy')
    area.remove()
    return ok
  } catch {
    return false
  }
}

const SAVED_CHATS_KEY = 'voxdev.workspace.savedChats'

const deriveChatTitle = (list: CenterChatMessage[]): string => {
  const firstUser = list.find((m) => m.role === 'user') ?? list[0]
  const text = (firstUser?.text ?? '').replace(/\s+/g, ' ').trim()
  return text.length > 42 ? `${text.slice(0, 42)}…` : text || 'Untitled chat'
}

const DEFAULT_AGENT_LABELS: AgentLabelMap = {
  groq: 'Groq',
  google: 'Google',
  openrouter: 'OpenRouter'
}

const PROVIDER_FAMILY: AgentLabelMap = DEFAULT_AGENT_LABELS

const toUiProvider = (p: string | undefined | null): AgentProvider =>
  p === 'google' ? 'google' : p === 'openrouter' ? 'openrouter' : 'groq'

const keyPlaceholder = (p: AgentProvider): string =>
  p === 'groq' ? 'gsk_…' : p === 'openrouter' ? 'sk-or-…' : 'AIza…'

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
  const [profileMenuOpen, setProfileMenuOpen] = useState(false)
  const [profileHelpOpen, setProfileHelpOpen] = useState(false)
  const [profilePanel, setProfilePanel] = useState<'shortcuts' | 'about' | 'ios' | null>(null)
  const [activeNav, setActiveNav] = useState<NavTab>('new-chat')
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [rightPanelOpen, setRightPanelOpen] = useState(false)

  const [prompt, setPrompt] = useState('')
  const [plusOpen, setPlusOpen] = useState(false)
  const [composerMode, setComposerMode] = useState<ComposerMode | null>(null)
  const [composerFiles, setComposerFiles] = useState<ComposerFile[]>([])
  const [composerMcps, setComposerMcps] = useState<ComposerMcp[]>([])
  const [selectedProject, setSelectedProject] = useState('inventory-management')
  const [selectedBranch, setSelectedBranch] = useState('main')
  const [selectedTarget, setSelectedTarget] = useState('This Computer')
  const [provider, setProvider] = useState<AgentProvider>('groq')
  const [selectedModel, setSelectedModel] = useState('Groq')
  const [isVoiceActive, setIsVoiceActive] = useState(false)
  const [voicePhase, setVoicePhase] = useState<VoicePhase>('idle')
  const {
    shown: voiceCaption,
    push: pushCaption,
    reset: resetCaption,
    whenShown: whenCaptionShown
  } = useWordByWordCaption()

  useEffect(() => {
    if (!voiceCaption) return
    setPrompt(voiceCaption)
  }, [voiceCaption])
  const [hasVoiceKey, setHasVoiceKey] = useState(false)
  const [voiceKeyDraft, setVoiceKeyDraft] = useState('')
  const [hasDeepgramKey, setHasDeepgramKey] = useState(false)
  const [deepgramKeyDraft, setDeepgramKeyDraft] = useState('')
  const [voiceId, setVoiceId] = useState('Ms9OTvWb99V6DwRHZn6q')
  const [voiceProviderLabel, setVoiceProviderLabel] = useState('ElevenLabs')
  const [statusBarVisible, setStatusBarVisible] = useState(true)
  const [layoutMenuOpen, setLayoutMenuOpen] = useState(false)
  const [splitMode, setSplitMode] = useState<'none' | 'down' | 'right'>('none')
  const [messages, setMessages] = useState<CenterChatMessage[]>([])
  const [chatBusy, setChatBusy] = useState(false)
  const [activeChatId, setActiveChatId] = useState<string | null>(null)
  const [recentsOpen, setRecentsOpen] = useState(true)
  const [savedChats, setSavedChats] = useState<SavedChat[]>(() => {
    try {
      const parsed = JSON.parse(localStorage.getItem(SAVED_CHATS_KEY) ?? '[]')
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  })
  const [chatMenu, setChatMenu] = useState<{ id: string; top: number; left: number } | null>(null)
  const [renamingChatId, setRenamingChatId] = useState<string | null>(null)
  const [renameDraft, setRenameDraft] = useState('')
  const [chatNotice, setChatNotice] = useState<string | null>(null)
  const renameInputRef = useRef<HTMLInputElement | null>(null)
  const cancelRenameRef = useRef(false)
  const chatNoticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [hasGroqKey, setHasGroqKey] = useState(false)
  const [hasGoogleKey, setHasGoogleKey] = useState(false)
  const [hasOpenRouterKey, setHasOpenRouterKey] = useState(false)
  const [agentLabels, setAgentLabels] = useState<AgentLabelMap>(DEFAULT_AGENT_LABELS)
  const [savedAgents, setSavedAgents] = useState<SavedAgentRow[]>([])
  const [activeAgentId, setActiveAgentId] = useState<string | null>(null)
  const [showKeyForm, setShowKeyForm] = useState(false)
  const [keyDraft, setKeyDraft] = useState('')
  const [labelDraft, setLabelDraft] = useState(DEFAULT_AGENT_LABELS.groq)
  const [keySaveBusy, setKeySaveBusy] = useState(false)
  const [keySaveFlash, setKeySaveFlash] = useState<string | null>(null)
  const keyInputRef = useRef<HTMLInputElement | null>(null)
  const keySaveFlashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const chatBusyRef = useRef(false)
  const chatScrollRef = useRef<HTMLDivElement | null>(null)
  const messagesEndRef = useRef<HTMLDivElement | null>(null)
  const promptInputRef = useRef<HTMLTextAreaElement | null>(null)
  const voiceListenRef = useRef<VoiceListenHandle | null>(null)
  const wakeListenRetryRef = useRef(0)
  const voiceModeRef = useRef(false)
  const voiceDoneRef = useRef<(() => void) | null>(null)
  const wakeActionRef = useRef<(phrase?: string) => void>(() => {})
  const wakeBusyRef = useRef(false)
  const speakingRef = useRef(false)
  const voiceTurnBusyRef = useRef(false)
  const claimMicRef = useRef<(steal?: boolean) => Promise<boolean>>(async () => true)
  const releaseMicRef = useRef<() => Promise<void>>(async () => {})
  const foreignMicHoldRef = useRef(false)
  const resumeWakeIfFreeRef = useRef<() => Promise<void>>(async () => {})

  const scrollChatToBottom = (): void => {
    const root = chatScrollRef.current
    const end = messagesEndRef.current
    const pin = (): void => {
      if (root) root.scrollTop = root.scrollHeight
      end?.scrollIntoView({ block: 'end', behavior: 'auto' })
    }
    requestAnimationFrame(() => {
      pin()
      requestAnimationFrame(pin)
    })
  }

  useEffect(() => {
    try {
      localStorage.setItem(SAVED_CHATS_KEY, JSON.stringify(savedChats))
    } catch {
      /* storage unavailable */
    }
  }, [savedChats])

  /** Stash the on-screen chat into the sidebar list (new entry or update the open one). */
  const stashCurrentChat = (): void => {
    if (messages.length === 0) return
    const title = deriveChatTitle(messages)
    if (activeChatId) {
      setSavedChats((prev) =>
        prev.map((c) =>
          c.id === activeChatId ? { ...c, title: c.renamed ? c.title : title, messages } : c
        )
      )
      return
    }
    setSavedChats((prev) => [
      {
        id: `chat-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        title,
        messages
      },
      ...prev
    ])
  }

  const handleNewChat = (): void => {
    stashCurrentChat()
    setActiveChatId(null)
    setMessages([])
    setPrompt('')
    setShowKeyForm(false)
    setKeySaveFlash(null)
    setActiveNav('new-chat')
    requestAnimationFrame(() => promptInputRef.current?.focus())
  }

  const handleOpenChat = (chat: SavedChat): void => {
    stashCurrentChat()
    setActiveChatId(chat.id)
    setMessages(chat.messages)
    setPrompt('')
    setActiveNav('new-chat')
    setChatMenu(null)
    setRenamingChatId(null)
    setSavedChats((prev) => prev.map((c) => (c.id === chat.id ? { ...c, unread: false } : c)))
    scrollChatToBottom()
  }

  const flashChatNotice = (text: string): void => {
    if (chatNoticeTimerRef.current) clearTimeout(chatNoticeTimerRef.current)
    setChatNotice(text)
    chatNoticeTimerRef.current = setTimeout(() => {
      setChatNotice(null)
      chatNoticeTimerRef.current = null
    }, 1600)
  }

  const openChatMenu = (chatId: string, anchor: HTMLElement): void => {
    const rect = anchor.getBoundingClientRect()
    const width = 232
    const height = 214
    const left = Math.min(Math.max(8, rect.right + 8), window.innerWidth - width - 8)
    const top =
      rect.top + height > window.innerHeight - 8
        ? Math.max(8, window.innerHeight - height - 8)
        : rect.top
    setChatMenu((current) => (current?.id === chatId ? null : { id: chatId, top, left }))
  }

  const togglePinChat = (chat: SavedChat): void => {
    setSavedChats((prev) => prev.map((c) => (c.id === chat.id ? { ...c, pinned: !c.pinned } : c)))
    setChatMenu(null)
  }

  const toggleUnreadChat = (chat: SavedChat): void => {
    setSavedChats((prev) => prev.map((c) => (c.id === chat.id ? { ...c, unread: !c.unread } : c)))
    setChatMenu(null)
  }

  const deleteChat = (chat: SavedChat): void => {
    setSavedChats((prev) => prev.filter((c) => c.id !== chat.id))
    if (activeChatId === chat.id) {
      setActiveChatId(null)
      setMessages([])
      setPrompt('')
    }
    if (renamingChatId === chat.id) setRenamingChatId(null)
    setChatMenu(null)
  }

  const startRenameChat = (chat: SavedChat): void => {
    cancelRenameRef.current = false
    setRenameDraft(chat.title)
    setRenamingChatId(chat.id)
    setChatMenu(null)
  }

  const commitRename = (id: string): void => {
    const next = renameDraft.replace(/\s+/g, ' ').trim()
    setRenamingChatId((current) => (current === id ? null : current))
    if (!next) return
    setSavedChats((prev) =>
      prev.map((c) =>
        c.id === id ? { ...c, title: next, renamed: next !== c.title || c.renamed } : c
      )
    )
  }

  const shareChat = async (chat: SavedChat): Promise<void> => {
    const body = chat.messages
      .map((message) => {
        const who =
          message.role === 'user' ? 'You' : message.role === 'assistant' ? 'Voxdev' : 'Note'
        return `${who}: ${message.text}`
      })
      .join('\n\n')
    const text = `${chat.title}\n\n${body}`
    setChatMenu(null)
    try {
      if (navigator.share) {
        await navigator.share({ title: chat.title, text })
        return
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
    }
    const copied = await copyConversationText(text)
    flashChatNotice(copied ? 'Conversation copied' : 'Could not copy conversation')
  }

  useEffect(() => {
    return () => {
      if (keySaveFlashTimerRef.current) clearTimeout(keySaveFlashTimerRef.current)
      if (chatNoticeTimerRef.current) clearTimeout(chatNoticeTimerRef.current)
    }
  }, [])

  useEffect(() => {
    if (!chatMenu) return
    const close = (event: MouseEvent): void => {
      const target = event.target as HTMLElement | null
      if (target?.closest('.ide-chat-menu, .ide-chats-item__more')) return
      setChatMenu(null)
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setChatMenu(null)
    }
    window.addEventListener('mousedown', close)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', close)
      window.removeEventListener('keydown', onKey)
    }
  }, [chatMenu])

  useEffect(() => {
    if (!renamingChatId) return
    renameInputRef.current?.focus()
    renameInputRef.current?.select()
  }, [renamingChatId])

  const flashKeySaved = (text: string): void => {
    if (keySaveFlashTimerRef.current) clearTimeout(keySaveFlashTimerRef.current)
    setKeySaveFlash(text)
    keySaveFlashTimerRef.current = setTimeout(() => {
      setKeySaveFlash(null)
      keySaveFlashTimerRef.current = null
    }, 2000)
  }

  const [openDropdown, setOpenDropdown] = useState<
    'project' | 'branch' | 'target' | 'model' | null
  >(null)

  const projects = ['inventory-management', 'VOXDEV-AI', 'backend-api']
  const branches = ['main', 'develop', 'feat/ui-panel']
  const targets = ['Cloud', 'This Computer', 'Remote SSH', 'Cloud Sandbox']

  const hasKeyFor = (p: AgentProvider): boolean =>
    p === 'groq' ? hasGroqKey : p === 'google' ? hasGoogleKey : hasOpenRouterKey
  const hasActiveKey = hasKeyFor(provider)
  const agentName = (p: AgentProvider, labels: AgentLabelMap = agentLabels): string =>
    labels[p] || DEFAULT_AGENT_LABELS[p]

  const applyAgentLabels = (labels?: Partial<AgentLabelMap> | null): AgentLabelMap => {
    // Merge — a partial payload must never wipe the other provider's label.
    const pick = (p: AgentProvider): string =>
      labels && typeof labels[p] === 'string' && labels[p]!.trim()
        ? labels[p]!.trim()
        : agentLabels[p] || DEFAULT_AGENT_LABELS[p]
    const next: AgentLabelMap = {
      groq: pick('groq'),
      google: pick('google'),
      openrouter: pick('openrouter')
    }
    setAgentLabels(next)
    return next
  }

  const applySavedAgents = (
    agents?: SavedAgentRow[] | null,
    nextActiveId?: string | null
  ): SavedAgentRow[] => {
    const list = Array.isArray(agents) ? agents.slice(0, 50) : savedAgents
    setSavedAgents(list)
    if (nextActiveId !== undefined) setActiveAgentId(nextActiveId)
    return list
  }

  // All named saved agents (many per provider). Never auto-removed on Save.
  const agentChoices: Array<{
    id: string
    name: string
    provider: AgentProvider
    family: string
    configured: boolean
  }> = savedAgents.map((a) => ({
    id: a.id,
    name: a.name,
    provider: a.provider,
    family: PROVIDER_FAMILY[a.provider],
    configured: hasKeyFor(a.provider)
  }))

  const applyKeyFlags = (snap: {
    hasGroqKey: boolean
    hasGoogleKey: boolean
    hasOpenRouterKey?: boolean
    hasVoiceKey?: boolean
    hasDeepgramKey?: boolean
    voiceProviderLabel?: string
    voice?: { voiceId?: string }
    agentLabels?: Partial<AgentLabelMap>
    agents?: SavedAgentRow[]
    activeAgentId?: string | null
  }): void => {
    setHasGroqKey(snap.hasGroqKey)
    setHasGoogleKey(snap.hasGoogleKey)
    setHasOpenRouterKey(!!snap.hasOpenRouterKey)
    if (typeof snap.hasVoiceKey === 'boolean') setHasVoiceKey(snap.hasVoiceKey)
    if (typeof snap.hasDeepgramKey === 'boolean') setHasDeepgramKey(snap.hasDeepgramKey)
    if (snap.voiceProviderLabel) setVoiceProviderLabel(snap.voiceProviderLabel)
    if (snap.voice?.voiceId) setVoiceId(snap.voice.voiceId)
    if (snap.agentLabels) applyAgentLabels(snap.agentLabels)
    if (snap.agents) applySavedAgents(snap.agents, snap.activeAgentId ?? null)
  }

  const pickAgent = async (agent: SavedAgentRow): Promise<void> => {
    setProvider(agent.provider)
    setActiveAgentId(agent.id)
    setSelectedModel(agent.name)
    setLabelDraft(agent.name)
    setOpenDropdown(null)
    setShowKeyForm(!hasKeyFor(agent.provider))
    if (window.electronAPI?.aiSettingsSetProvider) {
      const snap = await window.electronAPI.aiSettingsSetProvider({
        provider: agent.provider,
        agentId: agent.id
      })
      applyKeyFlags(snap)
      setSelectedModel(agent.name)
      setLabelDraft(agent.name)
    }
    void window.electronAPI?.aiSettingsSetModel?.({ model: 'Auto' })
  }

  const selectAuto = (): void => {
    setActiveAgentId(null)
    setSelectedModel('Auto')
    setLabelDraft('Auto')
    setShowKeyForm(false)
    void window.electronAPI?.aiSettingsSetModel?.({ model: 'Auto' })
  }

  const resolveChatModel = (label: string): string => {
    if (!label.trim() || label === 'Auto') return 'Auto'
    if (savedAgents.some((a) => a.name === label)) return label
    if (label.includes('/') || label.startsWith('gemini-')) return label
    return label
  }

  const applySnapshot = (
    snap: {
      provider: string
      model: string
      hasApiKey: boolean
      hasGroqKey: boolean
      hasGoogleKey: boolean
      hasOpenRouterKey?: boolean
      agentLabels?: Partial<AgentLabelMap>
      agents?: SavedAgentRow[]
      activeAgentId?: string | null
    },
    opts?: { revealKeyForm?: boolean }
  ): void => {
    const uiProvider = toUiProvider(snap.provider)
    setProvider(uiProvider)
    applyKeyFlags(snap)
    const labels = applyAgentLabels(snap.agentLabels)
    const autoOn = snap.model === 'Auto' && !snap.activeAgentId
    const list = applySavedAgents(snap.agents, autoOn ? null : (snap.activeAgentId ?? null))
    const active = autoOn
      ? null
      : (snap.activeAgentId && list.find((a) => a.id === snap.activeAgentId)) ||
        list.find((a) => a.provider === uiProvider) ||
        null
    // Keep the empty new-chat canvas clear. The key form opens from the agent menu or on send.
    if (opts?.revealKeyForm) setShowKeyForm(true)
    else setShowKeyForm(false)
    const display = autoOn ? 'Auto' : active?.name || agentName(uiProvider, labels)
    setSelectedModel(display)
    setLabelDraft(display)
  }

  useEffect(() => {
    let cancelled = false
    const load = async (): Promise<void> => {
      if (!window.electronAPI?.aiSettingsGet) return
      try {
        const snap = await window.electronAPI.aiSettingsGet()
        if (cancelled) return
        applySnapshot(snap)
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
    next: AgentProvider,
    opts?: { fromKeyForm?: boolean }
  ): Promise<void> => {
    setProvider(next)
    setSelectedModel(agentName(next))
    setLabelDraft(agentName(next))
    setKeyDraft('')
    if (keyInputRef.current) keyInputRef.current.value = ''
    const nextHasKey = hasKeyFor(next)
    if (opts?.fromKeyForm) setShowKeyForm(true)
    else setShowKeyForm(!nextHasKey)
    if (window.electronAPI?.aiSettingsSetProvider) {
      const snap = await window.electronAPI.aiSettingsSetProvider({ provider: next })
      const uiProvider = toUiProvider(snap.provider)
      setProvider(uiProvider)
      applyKeyFlags(snap)
      const labels = applyAgentLabels(snap.agentLabels)
      if (opts?.fromKeyForm) setShowKeyForm(true)
      else {
        const activeHas =
          uiProvider === 'groq'
            ? snap.hasGroqKey
            : uiProvider === 'google'
              ? snap.hasGoogleKey
              : !!snap.hasOpenRouterKey
        setShowKeyForm(!activeHas)
      }
      setSelectedModel(agentName(uiProvider, labels))
      setLabelDraft(agentName(uiProvider, labels))
      void window.electronAPI?.aiSettingsSetModel?.({ model: 'Auto' })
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
    const agentLabel = (labelDraft || agentName(provider)).trim() || agentName(provider)
    // Allow label-only save when this provider already has a key (empty key field).
    if (!key && !hasActiveKey) {
      setMessages((current) => [
        ...current,
        {
          role: 'note',
          text: `Key field is empty. Paste the ${agentName(provider)} API key here, then Save.`
        }
      ])
      keyInputRef.current?.focus()
      return
    }
    if (keySaveBusy) return
    setKeySaveBusy(true)
    try {
      const result = await window.electronAPI.aiSettingsSetKey({ key, provider, agentLabel })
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
      // Sibling keys: never force false on save — trust snapshot, keep prior if snap missing.
      const groqSaved = snap?.hasGroqKey ?? result.hasGroqKey ?? hasGroqKey
      const googleSaved = snap?.hasGoogleKey ?? result.hasGoogleKey ?? hasGoogleKey
      const openRouterSaved =
        snap?.hasOpenRouterKey ?? result.hasOpenRouterKey ?? hasOpenRouterKey
      setHasGroqKey(!!groqSaved)
      setHasGoogleKey(!!googleSaved)
      setHasOpenRouterKey(!!openRouterSaved)
      const labels = applyAgentLabels(result.agentLabels ?? snap?.agentLabels)
      const list = applySavedAgents(
        result.agents ?? snap?.agents,
        result.activeAgentId ?? snap?.activeAgentId ?? null
      )
      const uiProvider = toUiProvider(result.provider ?? snap?.provider ?? provider)
      setProvider(uiProvider)
      const active =
        (result.activeAgentId && list.find((a) => a.id === result.activeAgentId)) ||
        list.find((a) => a.name.toLowerCase() === agentLabel.toLowerCase()) ||
        list.find((a) => a.provider === uiProvider) ||
        null
      const display = active?.name || agentName(uiProvider, labels)
      setSelectedModel(display)
      setLabelDraft(display)
      setShowKeyForm(false)
      setKeyDraft('')
      if (keyInputRef.current) keyInputRef.current.value = ''
      const savedCount = [groqSaved, googleSaved, openRouterSaved].filter(Boolean).length
      const reboundNote = result.reboundMessage ? ` ${result.reboundMessage}` : ''
      const namesKept = list.map((a) => a.name).join(', ')
      const flash = result.labelOnly
        ? `Agent name saved · ${display}${list.length > 1 ? ` · ${list.length} agents` : ''}`
        : savedCount >= 2
          ? `Add / update API key · ${savedCount} keys · agents: ${namesKept}${reboundNote}`
          : `Add / update API key · ${display} saved${reboundNote}`
      flashKeySaved(flash)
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
      setHasOpenRouterKey(provider === 'openrouter' ? false : !!result?.hasOpenRouterKey)
      if (result?.agentLabels) applyAgentLabels(result.agentLabels)
      if (result?.agents) applySavedAgents(result.agents)
      setShowKeyForm(true)
      setKeyDraft('')
      setLabelDraft(agentName(provider))
      if (keyInputRef.current) keyInputRef.current.value = ''
      const cleared = agentName(provider)
      const keptParts: string[] = []
      if (provider !== 'groq' && result?.hasGroqKey) keptParts.push(agentName('groq'))
      if (provider !== 'google' && result?.hasGoogleKey) keptParts.push(agentName('google'))
      if (provider !== 'openrouter' && result?.hasOpenRouterKey)
        keptParts.push(agentName('openrouter'))
      const agentsNote =
        result?.agents && result.agents.length
          ? ` Agents kept: ${result.agents.map((a) => a.name).join(', ')}.`
          : ''
      const kept = keptParts.length ? ` ${keptParts.join(' + ')} still saved.` : ''
      setMessages((current) => [
        ...current,
        { role: 'note', text: `${cleared} API key cleared.${kept}${agentsNote}` }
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

  const stopVoiceListen = (): void => {
    voiceListenRef.current?.stop()
    voiceListenRef.current = null
  }

  /** Halt TTS playback and/or cancel listen/transcribe so the user can talk again. */
  const stopVoiceActivity = (): void => {
    stopSpeaking()
    voiceListenRef.current?.cancel()
    voiceListenRef.current = null
    speakingRef.current = false
    voiceModeRef.current = false
    voiceTurnBusyRef.current = false
    setIsVoiceActive(false)
    setVoicePhase('idle')
    setMessages((current) => [...withoutLiveVoiceNotes(current), { role: 'note', text: 'Voice stopped.' }])
    finishVoiceTurn()
    void releaseMicRef.current()
    window.setTimeout(() => {
      if (voiceTurnBusyRef.current || speakingRef.current || isSpeaking() || voiceListenRef.current) return
      void resumeWakeIfFreeRef.current()
    }, 700)
  }

  const speakReply = async (replyText: string): Promise<void> => {
    if (!settings.voiceChat || !voiceModeRef.current) return
    await pauseWakeWord()
    speakingRef.current = true
    setVoicePhase('speaking')
    const spoken = await speakAssistantReply(replyText, voiceId || settings.agentVoiceName)
    speakingRef.current = false
    setVoicePhase('idle')
    if (!spoken.ok) {
      setMessages((current) => [
        ...current,
        {
          role: 'note',
          text: spoken.error
            ? `Voice TTS: ${spoken.error}`
            : 'Voice TTS failed.'
        }
      ])
    }
    // Stop note is emitted by stopVoiceActivity when the user hits Stop.
  }

  const handleSubmit = (overrideText?: string, attached?: ComposerFile[]): Promise<void> => {
    const sendingFiles = attached !== undefined
    const fromComposer = overrideText === undefined || sendingFiles
    const typed = (sendingFiles ? prompt : (overrideText ?? prompt)).trim()
    const raw =
      typed ||
      (fromComposer && (sendingFiles || composerFiles.length > 0)
        ? 'Read the attached file and respond based on its contents.'
        : '')
    if (!raw) return Promise.resolve()
    const files = sendingFiles
      ? [
          ...composerFiles.filter((file) => !attached.some((item) => item.name === file.name)),
          ...attached
        ]
      : fromComposer
        ? composerFiles
        : []
    const extras = { mode: fromComposer ? composerMode : null, files, mcps: fromComposer ? composerMcps : [] }
    const text = fromComposer ? formatComposerShown(raw, extras) : raw
    const question = fromComposer ? buildComposerQuestion(raw, extras) : raw
    onSendMessage?.({
      prompt: text,
      project: selectedProject,
      branch: selectedBranch,
      target: selectedTarget,
      model: selectedModel
    })
    setPrompt('')
    if (fromComposer) {
      setComposerFiles([])
      setComposerMcps([])
      setPlusOpen(false)
    }

    if (chatBusyRef.current) {
      setMessages((current) => [...current, { role: 'note', text: 'Pehla kaam abhi chal raha hai.' }])
      return Promise.resolve()
    }

    setMessages((current) => [...current, { role: 'user', text }])

    if (!window.electronAPI?.aiAsk) {
      setMessages((current) => [
        ...current,
        { role: 'note', text: 'AI chat needs the Electron app (main process).' }
      ])
      return Promise.resolve()
    }

    const autoSelected = selectedModel === 'Auto'
    const hasAnyKey = hasGroqKey || hasGoogleKey || hasOpenRouterKey
    if (autoSelected ? !hasAnyKey : !hasActiveKey) {
      setShowKeyForm(true)
      setMessages((current) => [
        ...current,
        {
          role: 'note',
          text: autoSelected
            ? 'Paste at least one API key in Add API key above (in this app only), then Save.'
            : `Paste your ${agentName(provider)} API key in Add API key above (in this app only), then Save.`
        }
      ])
      return Promise.resolve()
    }

    chatBusyRef.current = true
    setChatBusy(true)
    const startedAt = performance.now()
    return (async () => {
      try {
        const result = await window.electronAPI!.aiAsk!({
          question,
          file: null,
          model: resolveChatModel(selectedModel),
          provider,
          workspaceRoot: `C:\\Projects\\${selectedProject}`
        })
        const workedMs = Math.round(performance.now() - startedAt)
        if (!result.ok) {
          if (/api key|auth failed/i.test(result.error)) setShowKeyForm(true)
          setMessages((current) => [...current, { role: 'note', text: result.error }])
          return
        }
        if (result.autoRoute) {
          setActiveAgentId(null)
          setSelectedModel('Auto')
          setLabelDraft('Auto')
          setMessages((current) => [...current, { role: 'note', text: result.autoRoute as string }])
        } else if (result.switchedTo) {
          setProvider(result.switchedTo.provider)
          setActiveAgentId(result.switchedTo.id)
          setSelectedModel(result.switchedTo.name)
          setMessages((current) => [
            ...current,
            {
              role: 'note',
              text: `Token limit exceed ho gayi. ${result.switchedFrom?.name || 'Agent'} se ${result.switchedTo?.name} par switch kar diya.`
            }
          ])
        }
        const reply = result.text || (result.fileAction ? '' : '(empty reply)')
        if (reply) setMessages((current) => [...current, { role: 'assistant', text: reply, workedMs }])
        if (result.fileAction) {
          const action = result.fileAction
          setMessages((current) => [
            ...current,
            {
              role: 'proposal',
              text:
                action.kind === 'command'
                  ? `Approve this terminal command in ${action.path}?`
                  : action.kind === 'delete'
                    ? `Approve delete of ${action.path}?`
                    : action.kind === 'mkdir'
                      ? `Approve folder create: ${action.path}?`
                      : `Approve write to ${action.path}?`,
              fileAction: action
            }
          ])
        }
        if (reply) await speakReply(reply)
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

  const settleFileAction = async (id: string, approve: boolean): Promise<void> => {
    if (!window.electronAPI?.aiApplyFileAction) {
      setMessages((current) => [...current, { role: 'note', text: 'File approval needs the Electron app.' }])
      return
    }
    chatBusyRef.current = true
    setChatBusy(true)
    try {
      const result = await window.electronAPI.aiApplyFileAction({ id, approve })
      setMessages((current) =>
        current.map((message) =>
          message.role === 'proposal' && message.fileAction?.id === id
            ? {
                role: 'note' as const,
                text: result.ok ? result.text : result.error
              }
            : message
        )
      )
      if (!result.ok) return
      if (result.followText) {
        setMessages((current) => [...current, { role: 'assistant', text: result.followText as string }])
      }
      if (result.fileAction) {
        const action = result.fileAction
        setMessages((current) => [
          ...current,
          {
            role: 'proposal',
            text:
              action.kind === 'command'
                ? `Approve this terminal command in ${action.path}?`
                : action.kind === 'delete'
                  ? `Approve delete of ${action.path}?`
                  : action.kind === 'mkdir'
                    ? `Approve folder create: ${action.path}?`
                    : `Approve write to ${action.path}?`,
            fileAction: action
          }
        ])
      }
    } catch (error) {
      setMessages((current) => [
        ...current,
        { role: 'note', text: error instanceof Error ? error.message : String(error) }
      ])
    } finally {
      chatBusyRef.current = false
      setChatBusy(false)
    }
  }

  const finishVoiceTurn = (): void => {
    const done = voiceDoneRef.current
    voiceDoneRef.current = null
    done?.()
  }

  const endVoiceTurn = (): void => {
    voiceTurnBusyRef.current = false
    voiceModeRef.current = false
    setIsVoiceActive(false)
    setMessages((current) => withoutLiveVoiceNotes(current))
    finishVoiceTurn()
    void releaseMicRef.current()
    window.setTimeout(() => {
      if (
        voiceTurnBusyRef.current ||
        speakingRef.current ||
        isSpeaking() ||
        voiceListenRef.current ||
        wakeBusyRef.current
      ) {
        return
      }
      void resumeWakeIfFreeRef.current()
    }, 700)
  }

  const toggleVoiceMode = async (opts?: { fromWake?: boolean }): Promise<void> => {
    // Second click while recording → stop & transcribe (cloud STT).
    if (isVoiceActive && voicePhase === 'listening') {
      voiceListenRef.current?.stop()
      return
    }
    if (
      voiceTurnBusyRef.current ||
      voicePhase === 'transcribing' ||
      voicePhase === 'speaking' ||
      speakingRef.current ||
      isSpeaking()
    ) {
      return
    }

    stopSpeaking()
    const claimed = await claimMicRef.current(!opts?.fromWake)
    if (!claimed) {
      finishVoiceTurn()
      void releaseMicRef.current()
      return
    }
    await pauseWakeWord()
    if (!opts?.fromWake) {
      await new Promise((resolve) => setTimeout(resolve, 180))
    } else {
      // Let the wake word finish before the command recorder starts.
      await new Promise((resolve) => setTimeout(resolve, 550))
    }

    const mic = opts?.fromWake ? { ok: true as const } : await ensureMicrophoneAccess()
    if (!mic.ok) {
      setMessages((current) => [
        ...current,
        { role: 'note', text: mic.error || 'Microphone unavailable' }
      ])
      finishVoiceTurn()
      void releaseMicRef.current()
      void resumeWakeIfFreeRef.current()
      return
    }

    const sttStatus = await window.electronAPI?.aiSttStatus?.()
    if (
      sttStatus &&
      !sttStatus.hasDeepgramKey &&
      !sttStatus.hasGroqKey &&
      !sttStatus.hasGoogleKey &&
      !sttStatus.hasOpenRouterKey &&
      !sttStatus.hasVoiceKey
    ) {
      setShowKeyForm(true)
      setMessages((current) => [
        ...current,
        {
          role: 'note',
          text: 'Cloud speech needs a Deepgram key, or a Groq / Google / OpenRouter key. Add one in API key, then try the mic again.'
        }
      ])
      finishVoiceTurn()
      void releaseMicRef.current()
      void resumeWakeIfFreeRef.current()
      return
    }

    voiceTurnBusyRef.current = true
    voiceModeRef.current = true
    setIsVoiceActive(true)
    resetCaption()
    setVoicePhase('listening')
    setMessages((current) => [
      ...current,
      {
        role: 'note',
        text: 'Listening...'
      }
    ])

    const handle = startVoiceDictation({
      lang: settings.voiceLanguage,
      ignoreSpeechMs: opts?.fromWake ? 450 : 280,
      onPhase: (phase) => {
        setVoicePhase(phase)
        if (phase === 'transcribing') {
          setMessages((current) => [
            ...current,
            { role: 'note', text: 'Transcribing…' }
          ])
        }
      },
      onPartial: (partial) => {
        if (partial && partial !== 'Transcribing…') pushCaption(partial)
      },
      onFinal: (rawText) => {
        const finalText = commandFromVoiceTranscript(rawText)
        if (!finalText) {
          resetCaption()
          stopVoiceListen()
          voiceListenRef.current = null
          if (opts?.fromWake && wakeListenRetryRef.current < 1) {
            wakeListenRetryRef.current += 1
            voiceTurnBusyRef.current = false
            setIsVoiceActive(false)
            void toggleVoiceMode({ fromWake: true })
            return
          }
          setVoicePhase('idle')
          setMessages((current) => [
            ...current,
            { role: 'note', text: "Didn't hear a finished question. Mic is idle until you speak again." }
          ])
          endVoiceTurn()
          return
        }
        wakeListenRetryRef.current = 0
        pushCaption(finalText)
        void (async () => {
          try {
            setVoicePhase('transcribing')
            await Promise.race([
              whenCaptionShown(),
              new Promise((resolve) => setTimeout(resolve, 3500))
            ])
            await new Promise((resolve) => setTimeout(resolve, 420))
            stopVoiceListen()
            setIsVoiceActive(false)
            setPrompt(finalText)
            await handleSubmit(finalText)
            resetCaption()
          } finally {
            endVoiceTurn()
          }
        })()
      },
      onNoSpeech: () => {
        resetCaption()
        setVoicePhase('idle')
        setMessages((current) => [
          ...current,
          { role: 'note', text: "Didn't hear a finished question. Mic is idle until you speak again." }
        ])
        endVoiceTurn()
      },
      onError: (message) => {
        stopVoiceListen()
        resetCaption()
        setVoicePhase('idle')
        setMessages((current) => [...current, { role: 'note', text: message }])
        endVoiceTurn()
      },
      onEnd: () => {
        voiceListenRef.current = null
        setIsVoiceActive(false)
        if (!voiceTurnBusyRef.current) {
          setVoicePhase((p) => (p === 'speaking' ? p : 'idle'))
        }
      }
    })

    if ('error' in handle) {
      setVoicePhase('idle')
      setMessages((current) => [...current, { role: 'note', text: handle.error }])
      endVoiceTurn()
      return
    }
    voiceListenRef.current = handle
  }

  const { pause: pauseWakeWord, resume: resumeWakeWord } = useWakeWord({
    enabled: true,
    onDetected: (payload) => wakeActionRef.current(payload.keyword),
    onError: (message) => {
      setMessages((current) => [...current, { role: 'note', text: `Wake word: ${message}` }])
    }
  })

  const resumeWakeIfFree = async (): Promise<void> => {
    if (foreignMicHoldRef.current) return
    await resumeWakeWord()
  }
  resumeWakeIfFreeRef.current = resumeWakeIfFree

  const { claim: claimMic, release: releaseMic, foreignHoldRef } = useVoiceMicSession({
    role: 'home',
    onForeignHold: () => {
      foreignMicHoldRef.current = true
      void pauseWakeWord()
      if (
        voiceListenRef.current ||
        speakingRef.current ||
        isSpeaking() ||
        voiceTurnBusyRef.current
      ) {
        stopSpeaking()
        voiceListenRef.current?.cancel()
        voiceListenRef.current = null
        speakingRef.current = false
        voiceModeRef.current = false
        voiceTurnBusyRef.current = false
        setIsVoiceActive(false)
        setVoicePhase('idle')
        setMessages((current) => withoutLiveVoiceNotes(current))
        finishVoiceTurn()
      } else {
        setMessages((current) => withoutLiveVoiceNotes(current))
      }
    },
    onForeignRelease: () => {
      foreignMicHoldRef.current = false
      if (
        voiceTurnBusyRef.current ||
        speakingRef.current ||
        isSpeaking() ||
        voiceListenRef.current ||
        wakeBusyRef.current
      ) {
        return
      }
      void resumeWakeWord()
    }
  })
  claimMicRef.current = claimMic
  releaseMicRef.current = releaseMic
  foreignMicHoldRef.current = foreignHoldRef.current

  /** "Voxdev" → free the mic → run one STT command → resume wake-word listening. */
  const runVoiceCommandFromWake = async (phrase?: string): Promise<void> => {
    if (
      wakeBusyRef.current ||
      speakingRef.current ||
      isSpeaking() ||
      voiceListenRef.current ||
      chatBusyRef.current ||
      foreignMicHoldRef.current
    )
      return
    const claimed = await claimMicRef.current(false)
    if (!claimed) return
    wakeBusyRef.current = true
    wakeListenRetryRef.current = 0
    try {
      setMessages((current) => [...current, { role: 'note', text: heardWakeNote(phrase) }])
      await pauseWakeWord()
      await new Promise<void>((resolve) => {
        voiceDoneRef.current = resolve
        void toggleVoiceMode({ fromWake: true }).then(() => {
          if (!voiceListenRef.current && !chatBusyRef.current && !speakingRef.current && !voiceTurnBusyRef.current) {
            finishVoiceTurn()
            void releaseMicRef.current()
          }
        })
      })
      await new Promise((resolve) => setTimeout(resolve, 700))
      if (!speakingRef.current && !isSpeaking() && !voiceListenRef.current) {
        await resumeWakeIfFreeRef.current()
      }
    } finally {
      wakeBusyRef.current = false
    }
  }

  useEffect(() => {
    wakeActionRef.current = (phrase?: string) => void runVoiceCommandFromWake(phrase)
  })

  useEffect(() => {
    return () => {
      voiceModeRef.current = false
      stopSpeaking()
      voiceListenRef.current?.cancel()
      voiceListenRef.current = null
    }
  }, [])

  const saveVoiceKey = async (): Promise<void> => {
    const key = voiceKeyDraft.trim()
    if (!key || !window.electronAPI?.aiSettingsSetVoiceKey) return
    const result = await window.electronAPI.aiSettingsSetVoiceKey({ key })
    setVoiceKeyDraft('')
    if (result.ok) {
      setHasVoiceKey(!!result.hasVoiceKey)
      if (result.voiceProviderLabel) setVoiceProviderLabel(result.voiceProviderLabel)
      if (result.voice?.voiceId) setVoiceId(result.voice.voiceId)
      flashKeySaved('ElevenLabs voice key saved (encrypted).')
    } else {
      setMessages((current) => [
        ...current,
        { role: 'note', text: result.error || 'Voice key save failed' }
      ])
    }
  }

  const saveDeepgramKey = async (): Promise<void> => {
    const key = deepgramKeyDraft.trim()
    if (!key || !window.electronAPI?.aiSettingsSetDeepgramKey) return
    const result = await window.electronAPI.aiSettingsSetDeepgramKey({ key })
    setDeepgramKeyDraft('')
    if (result.ok) {
      setHasDeepgramKey(!!result.hasDeepgramKey)
      flashKeySaved('Deepgram key saved (encrypted).')
    } else {
      setMessages((current) => [
        ...current,
        { role: 'note', text: result.error || 'Deepgram key save failed' }
      ])
    }
  }

  // Chronological chat: oldest at top, newest at bottom — pin viewport to latest.
  useEffect(() => {
    scrollChatToBottom()
  }, [messages, chatBusy])

  // Empty new chat matches the home composer: Tab focuses it, same as "Plan New Idea".
  useEffect(() => {
    const onTab = (event: KeyboardEvent): void => {
      if (event.key !== 'Tab' || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) {
        return
      }
      if (activeNav !== 'new-chat' || messages.length > 0 || chatBusy) return
      const el = event.target as HTMLElement | null
      if (el?.closest('input, textarea, select, button, a, [contenteditable="true"]')) return
      event.preventDefault()
      promptInputRef.current?.focus()
    }
    window.addEventListener('keydown', onTab)
    return () => window.removeEventListener('keydown', onTab)
  }, [activeNav, messages.length, chatBusy])

  useEffect(() => {
    const id = requestAnimationFrame(() => promptInputRef.current?.focus())
    return () => cancelAnimationFrame(id)
  }, [])

  useEffect(() => {
    syncComposerTextareaHeight(promptInputRef.current, 140)
  }, [prompt])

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
      } else if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && key === ',') {
        event.preventDefault()
        setProfileMenuOpen(false)
        setProfileHelpOpen(false)
        setSettingsOpen(true)
      } else if (event.key === 'Escape') {
        setProfileMenuOpen(false)
        setProfileHelpOpen(false)
        setProfilePanel(null)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [selectedProject])

  const isEmptyChat = messages.length === 0 && !chatBusy
  const voiceButtonState: VoiceState =
    voicePhase === 'speaking' ? 'speaking' : voicePhase === 'idle' ? 'idle' : 'listening'
  const visibleChats = orderSavedChats(savedChats)
  const menuChat = chatMenu ? (savedChats.find((chat) => chat.id === chatMenu.id) ?? null) : null
  const projectLabel =
    isEmptyChat && selectedProject === 'inventory-management' ? 'Select Repository' : selectedProject
  const branchLabel = isEmptyChat && selectedBranch === 'main' ? 'Select branch' : selectedBranch
  const targetLabel = isEmptyChat && selectedTarget === 'This Computer' ? 'Cloud' : selectedTarget

  return (
    <div
      className="ide-shell"
      onClick={() => {
        if (openDropdown) setOpenDropdown(null)
        if (layoutMenuOpen) setLayoutMenuOpen(false)
        if (profileMenuOpen) {
          setProfileMenuOpen(false)
          setProfileHelpOpen(false)
        }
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
                  onClick={handleNewChat}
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

              {/* Recents — saved chat threads (like ChatGPT recents) */}
              <div className="ide-chats-header">
                <button
                  type="button"
                  className="ide-recents-toggle"
                  onClick={() => setRecentsOpen((open) => !open)}
                >
                  <span>Recents</span>
                  <svg
                    width="11"
                    height="11"
                    viewBox="0 0 12 12"
                    fill="none"
                    className={`ide-recents-caret ${recentsOpen ? 'is-open' : ''}`}
                    aria-hidden="true"
                  >
                    <path
                      d="M3 4.5L6 7.5L9 4.5"
                      stroke="currentColor"
                      strokeWidth="1.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </button>
                <WorkspacePickerPopover
                  onSelectProject={(repo) => setSelectedProject(repo)}
                  onSelectWorkspace={(ws) => setSelectedTarget(ws)}
                  onUseExisting={() => console.log('Open existing folder dialog')}
                  onNewFolder={() => console.log('Create new folder')}
                />
              </div>

              {/* Saved chats — click to reopen the same thread */}
              {recentsOpen && visibleChats.length > 0 && (
                <div className="ide-chats-list">
                  {visibleChats.map((chat) => (
                    <div
                      key={chat.id}
                      className={`ide-chats-item ${activeChatId === chat.id ? 'is-active' : ''} ${
                        chat.unread ? 'is-unread' : ''
                      } ${chatMenu?.id === chat.id ? 'is-menu-open' : ''}`}
                    >
                      {renamingChatId === chat.id ? (
                        <input
                          ref={renameInputRef}
                          className="ide-chats-item__rename"
                          value={renameDraft}
                          aria-label="Rename chat"
                          onChange={(event) => setRenameDraft(event.target.value)}
                          onBlur={() => {
                            if (cancelRenameRef.current) {
                              cancelRenameRef.current = false
                              return
                            }
                            commitRename(chat.id)
                          }}
                          onKeyDown={(event) => {
                            if (event.key === 'Escape') {
                              event.preventDefault()
                              cancelRenameRef.current = true
                              setRenamingChatId(null)
                              return
                            }
                            if (event.key === 'Enter') {
                              event.preventDefault()
                              commitRename(chat.id)
                            }
                          }}
                        />
                      ) : (
                        <button
                          type="button"
                          className="ide-chats-item__open"
                          onClick={() => handleOpenChat(chat)}
                        >
                          {chat.unread && <span className="ide-chats-item__dot" aria-hidden="true" />}
                          {chat.pinned && (
                            <svg
                              className="ide-chats-item__pin"
                              width="12"
                              height="12"
                              viewBox="0 0 16 16"
                              fill="none"
                              aria-hidden="true"
                            >
                              <path
                                d="M6.2 2.4h3.6l-.5 3.6 2 1.5H4.7l2-1.5-.5-3.6ZM8 7.5v6"
                                stroke="currentColor"
                                strokeWidth="1.3"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            </svg>
                          )}
                          <span className="ide-chats-item__title">{chat.title}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        className="ide-chats-item__more"
                        aria-label={`Options for ${chat.title}`}
                        aria-haspopup="menu"
                        aria-expanded={chatMenu?.id === chat.id}
                        onClick={(event) => openChatMenu(chat.id, event.currentTarget)}
                      >
                        <svg width="15" height="15" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                          <circle cx="8" cy="3.15" r="1.15" />
                          <circle cx="8" cy="8" r="1.15" />
                          <circle cx="8" cy="12.85" r="1.15" />
                        </svg>
                      </button>
                    </div>
                  ))}
                </div>
              )}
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
                <div className="ide-profile-anchor" onClick={(event) => event.stopPropagation()}>
                  <button
                    type="button"
                    className={`ide-profile-btn ${profileMenuOpen ? 'is-open' : ''}`}
                    title={`Signed in as ${user.name || user.email}`}
                    aria-haspopup="menu"
                    aria-expanded={profileMenuOpen}
                    onClick={() => {
                      setProfileHelpOpen(false)
                      setProfileMenuOpen((open) => !open)
                    }}
                  >
                    <div className="ide-avatar-basic">
                      {(user.name || user.email).charAt(0).toUpperCase()}
                      <span className="ide-avatar-dot" aria-hidden="true" />
                    </div>
                    <span className="ide-profile-email">{user.name || user.email}</span>
                  </button>
                  {profileMenuOpen && (
                    <div className="ide-profile-menu" role="menu" aria-label="Account">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setProfileMenuOpen(false)
                          setSettingsOpen(true)
                        }}
                      >
                        <span className="ide-profile-menu__label">
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                            <circle cx="12" cy="12" r="3" stroke="currentColor" strokeWidth="1.6" />
                            <path
                              d="M12 3.2v2.1M12 18.7v2.1M4.9 6.2l1.5 1.5M17.6 16.3l1.5 1.5M3.2 12h2.1M18.7 12h2.1M4.9 17.8l1.5-1.5M17.6 7.7l1.5-1.5"
                              stroke="currentColor"
                              strokeWidth="1.6"
                              strokeLinecap="round"
                            />
                          </svg>
                          Settings
                        </span>
                        <span className="ide-profile-menu__hint">Ctrl+,</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setProfileMenuOpen(false)
                          setProfilePanel('ios')
                        }}
                      >
                        <span className="ide-profile-menu__label">
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                            <rect
                              x="7"
                              y="3"
                              width="10"
                              height="18"
                              rx="2"
                              stroke="currentColor"
                              strokeWidth="1.6"
                            />
                            <circle cx="12" cy="17.5" r="0.8" fill="currentColor" />
                          </svg>
                          Get the iOS App
                        </span>
                      </button>
                      <div className="ide-profile-menu__help">
                        <button
                          type="button"
                          role="menuitem"
                          aria-haspopup="menu"
                          aria-expanded={profileHelpOpen}
                          className={profileHelpOpen ? 'is-open' : ''}
                          onClick={() => setProfileHelpOpen((open) => !open)}
                        >
                          <span className="ide-profile-menu__label">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                              <circle cx="12" cy="12" r="8.2" stroke="currentColor" strokeWidth="1.6" />
                              <path
                                d="M9.6 9.4a2.4 2.4 0 1 1 3.3 2.2c-.7.3-1.1.8-1.1 1.5V13.6"
                                stroke="currentColor"
                                strokeWidth="1.6"
                                strokeLinecap="round"
                              />
                              <circle cx="11.8" cy="16.6" r="0.8" fill="currentColor" />
                            </svg>
                            Help
                          </span>
                          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                            <path
                              d="M6 3.5L10.5 8 6 12.5"
                              stroke="currentColor"
                              strokeWidth="1.4"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                        </button>
                        {profileHelpOpen && (
                          <div className="ide-profile-submenu" role="menu" aria-label="Help">
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setProfileMenuOpen(false)
                                setProfileHelpOpen(false)
                                setProfilePanel('shortcuts')
                              }}
                            >
                              Keyboard Shortcuts
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setProfileMenuOpen(false)
                                setProfileHelpOpen(false)
                                setProfilePanel('about')
                              }}
                            >
                              About VOXDEV AI
                            </button>
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setProfileMenuOpen(false)
                          onSignOut()
                        }}
                      >
                        <span className="ide-profile-menu__label">
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                            <path
                              d="M10 7V5.5A1.5 1.5 0 0 1 11.5 4h7A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 10 18.5V17"
                              stroke="currentColor"
                              strokeWidth="1.6"
                              strokeLinecap="round"
                            />
                            <path
                              d="M13.5 12H4M7 8.5 3.5 12 7 15.5"
                              stroke="currentColor"
                              strokeWidth="1.6"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                          Log Out
                        </span>
                      </button>
                    </div>
                  )}
                </div>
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
              <div
                className={`ide-composer-wrap${messages.length > 0 || chatBusy ? ' ide-composer-wrap--chatting' : ' ide-composer-wrap--home'}`}
              >
                <div
                  ref={chatScrollRef}
                  className="ide-center-chat"
                  aria-live="polite"
                  data-chat-order="oldest-top"
                  data-chat-anchor="bottom"
                >
                  <div className="ide-center-chat__pin">
                  {showKeyForm && (
                    <div className="ide-center-keyform" role="region" aria-label="Add API key">
                      <div className="ide-center-keyform__head">
                        <strong>Add API key</strong>
                        <button
                          type="button"
                          className="ide-center-keyform__close"
                          onClick={() => setShowKeyForm(false)}
                          aria-label="Close API key form"
                          title="Close"
                        >
                          <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                            <path
                              d="M3 3L9 9M9 3L3 9"
                              stroke="currentColor"
                              strokeWidth="1.4"
                              strokeLinecap="round"
                            />
                          </svg>
                        </button>
                      </div>
                      <p>
                        Paste your key <em>here on the home chat</em> (not in coordinator chat). Pick the
                        matching provider tab (Groq / Google / OpenRouter) — the agent name alone does not
                        choose the API. OpenRouter keys start with <code>sk-or-</code>. Saving one never
                        removes the others. Encrypted in userData/ai-settings + gitignored{' '}
                        <code>.voxdev/secrets</code>.
                      </p>
                      <div className="ide-center-keyform__providers">
                        <button
                          type="button"
                          className={provider === 'groq' ? 'is-active' : ''}
                          onClick={() => void selectProvider('groq', { fromKeyForm: true })}
                        >
                          {agentName('groq')} {hasGroqKey ? '✓' : ''}
                        </button>
                        <button
                          type="button"
                          className={provider === 'google' ? 'is-active' : ''}
                          onClick={() => void selectProvider('google', { fromKeyForm: true })}
                        >
                          {agentName('google')} {hasGoogleKey ? '✓' : ''}
                        </button>
                        <button
                          type="button"
                          className={provider === 'openrouter' ? 'is-active' : ''}
                          onClick={() => void selectProvider('openrouter', { fromKeyForm: true })}
                        >
                          {agentName('openrouter')} {hasOpenRouterKey ? '✓' : ''}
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
                        placeholder={keyPlaceholder(provider)}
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
                        <button type="button" onClick={() => setShowKeyForm(false)}>
                          Close
                        </button>
                      </div>
                      <hr className="ide-center-keyform__sep" />
                      <strong>Voice TTS — {voiceProviderLabel}</strong>
                      <p>
                        ElevenLabs key stays in <code>.env</code> as <code>ELEVENLABS_API_KEY</code>.
                        A saved voice key is optional and does not replace the chat key.
                        {hasVoiceKey ? ' Key on file.' : ' Using the key from .env.'}
                      </p>
                      <label className="ide-center-keyform__label" htmlFor="ide-home-voice-key">
                        Voice / ElevenLabs key
                      </label>
                      <input
                        id="ide-home-voice-key"
                        type="password"
                        autoComplete="off"
                        spellCheck={false}
                        placeholder="sk_…"
                        value={voiceKeyDraft}
                        onChange={(event) => setVoiceKeyDraft(event.target.value)}
                        onPaste={(event) => {
                          const pasted = event.clipboardData.getData('text')
                          if (pasted) {
                            event.preventDefault()
                            setVoiceKeyDraft(pasted.trim())
                          }
                        }}
                      />
                      <div className="ide-center-keyform__actions">
                        <button type="button" onClick={() => void saveVoiceKey()}>
                          Save voice key
                        </button>
                        {hasVoiceKey && (
                          <button
                            type="button"
                            onClick={() => {
                              void window.electronAPI?.aiSettingsClearVoiceKey?.().then((snap) => {
                                if (snap) applyKeyFlags(snap)
                              })
                            }}
                          >
                            Clear voice key
                          </button>
                        )}
                      </div>
                      <hr className="ide-center-keyform__sep" />
                      <strong>Voice STT — Deepgram nova-3</strong>
                      <p>
                        Deepgram is the first speech-to-text hop. If the key is missing or Deepgram
                        fails, Groq Whisper is used. The key stays encrypted.
                        {hasDeepgramKey ? ' Key on file.' : ' No Deepgram key saved yet.'}
                      </p>
                      <label className="ide-center-keyform__label" htmlFor="ide-home-deepgram-key">
                        Deepgram API key
                      </label>
                      <input
                        id="ide-home-deepgram-key"
                        type="password"
                        autoComplete="off"
                        spellCheck={false}
                        placeholder="Deepgram API key"
                        value={deepgramKeyDraft}
                        onChange={(event) => setDeepgramKeyDraft(event.target.value)}
                        onPaste={(event) => {
                          const pasted = event.clipboardData.getData('text')
                          if (pasted) {
                            event.preventDefault()
                            setDeepgramKeyDraft(pasted.trim())
                          }
                        }}
                      />
                      <div className="ide-center-keyform__actions">
                        <button type="button" onClick={() => void saveDeepgramKey()}>
                          Save Deepgram key
                        </button>
                        {hasDeepgramKey && (
                          <button
                            type="button"
                            onClick={() => {
                              void window.electronAPI?.aiSettingsClearDeepgramKey?.().then((snap) => {
                                if (snap) applyKeyFlags(snap)
                              })
                            }}
                          >
                            Clear Deepgram key
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                  {!showKeyForm && keySaveFlash && (
                    <div className="ide-center-key-flash" role="status" aria-live="polite">
                      {keySaveFlash}
                    </div>
                  )}
                  {!showKeyForm && !keySaveFlash && (
                    <button
                      type="button"
                      className="ide-center-key-toggle"
                      onClick={() => {
                        setLabelDraft(agentName(provider))
                        setShowKeyForm(true)
                      }}
                    >
                      Add API key
                    </button>
                  )}
                  {/* Oldest → newest (array order); never reverse */}
                  {messages.map((message, index) => {
                    if (message.role === 'proposal' && message.fileAction) {
                      const action = message.fileAction
                      return (
                        <div
                          key={`proposal-${action.id}-${index}`}
                          className="ide-center-msg ide-center-msg--proposal"
                          data-chat-index={index}
                        >
                          <ChatPlainMessage role="assistant" text={message.text} actions={false} />
                          <pre className="ide-center-proposal__diff">{action.diffPreview}</pre>
                          <div className="ide-center-proposal__actions">
                            <button
                              type="button"
                              className="ide-center-proposal__apply"
                              onClick={() => void settleFileAction(action.id, true)}
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              className="ide-center-proposal__reject"
                              onClick={() => void settleFileAction(action.id, false)}
                            >
                              Reject
                            </button>
                          </div>
                        </div>
                      )
                    }
                    return (
                    <ChatPlainMessage
                      key={`m-${index}-${message.role}`}
                      role={message.role === 'proposal' ? 'note' : message.role}
                      text={message.text}
                      workedMs={message.workedMs}
                      className={`ide-center-msg ide-center-msg--${message.role}`}
                      data-chat-index={index}
                      onBranch={
                        message.role === 'assistant' ? () => setPrompt(message.text) : undefined
                      }
                      onRetry={
                        message.role === 'assistant'
                          ? () => {
                              for (let i = index - 1; i >= 0; i -= 1) {
                                const earlier = messages[i]
                                if (earlier?.role === 'user') {
                                  handleSubmit(earlier.text)
                                  return
                                }
                              }
                            }
                          : undefined
                      }
                    />
                    )
                  })}
                  {chatBusy && <ChatThinking />}
                  <div ref={messagesEndRef} data-chat-end="" />
                  </div>
                </div>
                {!isEmptyChat && !showKeyForm && !keySaveFlash && (
                  <button
                    type="button"
                    className="ide-center-key-toggle ide-center-key-toggle--dock"
                    onClick={() => {
                      setLabelDraft(agentName(provider))
                      setShowKeyForm(true)
                    }}
                  >
                    Add API key
                  </button>
                )}
                {/* Context Dropdown Row */}
                <div className="ide-context-row" onClick={(e) => e.stopPropagation()}>
                  {/* Project Dropdown */}
                  <div className="ide-dropdown">
                    <button
                      type="button"
                      className="ide-context-btn ide-context-btn--primary"
                      onClick={() => toggleDropdown('project')}
                    >
                      <span>{projectLabel}</span>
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
                      <span>{branchLabel}</span>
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
                      {targetLabel === 'Cloud' ? (
                        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                          <path
                            d="M5 11.6h6.15a2.3 2.3 0 0 0 .25-4.58A3.15 3.15 0 0 0 5.15 5.5 2.15 2.15 0 0 0 5 11.6Z"
                            stroke="currentColor"
                            strokeWidth="1.2"
                            strokeLinejoin="round"
                          />
                        </svg>
                      ) : (
                        <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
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
                      )}
                      <span>{targetLabel}</span>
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

                <VoiceCaption
                  text={voiceCaption}
                  live={voicePhase === 'listening' || voicePhase === 'transcribing'}
                />
                {/* Centered home card: prompt on top, controls on the bottom row */}
                <div className={`ide-prompt-box${composerFiles.length > 0 ? ' ide-prompt-box--files' : ''}`}>
                  <ComposerFileCards
                    files={composerFiles}
                    onRemove={(name) =>
                      setComposerFiles((current) => current.filter((file) => file.name !== name))
                    }
                  />
                  <textarea
                    ref={promptInputRef}
                    className="ide-prompt-input"
                    placeholder={
                      isEmptyChat
                        ? 'Plan, Build, / for skills, @ for context'
                        : 'Plan, @ for context, / for commands'
                    }
                    value={prompt}
                    disabled={chatBusy}
                    onChange={(e) => {
                      setPrompt(e.target.value)
                      syncComposerTextareaHeight(e.target, 140)
                    }}
                    onKeyDown={handleKeyDown}
                    rows={1}
                  />

                  <ComposerContextChips
                    mode={composerMode}
                    mcps={composerMcps}
                    onClearMode={() => setComposerMode(null)}
                    onRemoveMcp={(id) =>
                      setComposerMcps((current) => current.filter((mcp) => mcp.id !== id))
                    }
                  />
                  <div className="ide-prompt-toolbar">
                  <ComposerPlusMenu
                    open={plusOpen}
                    mode={composerMode}
                    onClose={() => setPlusOpen(false)}
                    onSelectMode={setComposerMode}
                    onAttachFile={(file) =>
                      setComposerFiles((current) => [
                        ...current.filter((item) => item.name !== file.name),
                        file
                      ])
                    }
                    onAttachFiles={(items) =>
                      setComposerFiles((current) => {
                        const names = new Set(items.map((item) => item.name))
                        return [...current.filter((item) => !names.has(item.name)), ...items]
                      })
                    }
                    onSelectMcp={(mcp) =>
                      setComposerMcps((current) =>
                        current.some((item) => item.id === mcp.id) ? current : [...current, mcp]
                      )
                    }
                  >
                  <button
                    type="button"
                    className="ide-add-btn"
                    title="Add"
                    aria-label="Add"
                    aria-expanded={plusOpen}
                    onClick={() => setPlusOpen((open) => !open)}
                  >
                    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                      <path
                        d="M8 3V13M3 8H13"
                        stroke="currentColor"
                        strokeWidth="1.6"
                        strokeLinecap="round"
                      />
                    </svg>
                  </button>
                  </ComposerPlusMenu>

                  <div className="ide-prompt-actions__right" onClick={(e) => e.stopPropagation()}>
                      {/* Agents list: every named saved agent (cap 50); Save never removes siblings */}
                      <ComposerAutoPicker
                        buttonClassName="ide-model-btn"
                        agents={agentChoices}
                        activeAgentId={activeAgentId}
                        onPickAgent={(agent) =>
                          void pickAgent({
                            id: agent.id,
                            name: agent.name,
                            provider: agent.provider as AgentProvider
                          })
                        }
                        onSelectAuto={selectAuto}
                        onAddKey={() => {
                          setLabelDraft(agentName(provider))
                          setShowKeyForm(true)
                        }}
                      />

                      {/* Mic Icon */}
                      <button
                        type="button"
                        className={`ide-mic-btn ${
                          voicePhase === 'listening'
                            ? 'is-listening'
                            : voicePhase === 'transcribing'
                              ? 'is-transcribing'
                              : voicePhase === 'speaking'
                                ? 'is-speaking'
                                : ''
                        }`}
                        title={
                          voicePhase === 'listening'
                            ? 'Stop & transcribe'
                            : voicePhase === 'transcribing'
                              ? 'Transcribing…'
                              : voicePhase === 'speaking'
                                ? 'Speaking…'
                                : `Voice assistant (${voiceProviderLabel})`
                        }
                        aria-pressed={isVoiceActive}
                        disabled={voicePhase === 'transcribing' || voicePhase === 'speaking'}
                        onClick={() => void toggleVoiceMode()}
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

                      {voicePhase !== 'idle' && (
                        <button
                          type="button"
                          className="ide-voice-stop-btn"
                          title={
                            voicePhase === 'speaking'
                              ? 'Stop voice reply'
                              : voicePhase === 'listening'
                                ? 'Cancel listening'
                                : 'Cancel transcription'
                          }
                          aria-label="Stop voice"
                          onClick={() => stopVoiceActivity()}
                        >
                          Stop
                        </button>
                      )}

                      <VoxdevWave
                        state={voiceButtonState}
                        size={30}
                        onClick={() => {
                          if (chatBusy && voicePhase === 'idle') return
                          if (prompt.trim() && voicePhase === 'idle') handleSubmit()
                          else void toggleVoiceMode()
                        }}
                      />
                  </div>
                  </div>
                </div>

                <div className="ide-below-composer">
                  <button
                    type="button"
                    className="ide-plan-idea-btn"
                    onClick={() => promptInputRef.current?.focus()}
                  >
                    <span>Plan New Idea</span>
                    <kbd>Tab</kbd>
                  </button>
                  <button type="button" className="ide-connect-repos-btn">
                    <svg width="15" height="15" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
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
      {menuChat && chatMenu && (
        <div
          className="ide-chat-menu"
          role="menu"
          style={{ top: chatMenu.top, left: chatMenu.left }}
        >
          <button type="button" role="menuitem" onClick={() => void shareChat(menuChat)}>
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <circle cx="4" cy="8" r="1.4" stroke="currentColor" strokeWidth="1.3" />
              <circle cx="12" cy="4.2" r="1.4" stroke="currentColor" strokeWidth="1.3" />
              <circle cx="12" cy="11.8" r="1.4" stroke="currentColor" strokeWidth="1.3" />
              <path d="M5.3 7.3L10.6 4.8M5.3 8.7L10.6 11.2" stroke="currentColor" strokeWidth="1.3" />
            </svg>
            <span>Share conversation</span>
          </button>
          <button type="button" role="menuitem" onClick={() => togglePinChat(menuChat)}>
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="M6 2.4h4l-.6 4.1 1.9 1.4H4.7l1.9-1.4L6 2.4ZM8 7.9v5.7"
                stroke="currentColor"
                strokeWidth="1.3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span>{menuChat.pinned ? 'Unpin' : 'Pin'}</span>
          </button>
          <button type="button" role="menuitem" onClick={() => startRenameChat(menuChat)}>
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="M9.2 2.8l2 2L5.4 10.6 3.2 11.2l.6-2.2L9.2 2.8Z"
                stroke="currentColor"
                strokeWidth="1.3"
                strokeLinejoin="round"
              />
            </svg>
            <span>Rename</span>
          </button>
          <button type="button" role="menuitem" onClick={() => toggleUnreadChat(menuChat)}>
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="M2.6 3.4h10.8v7.4H8.4L5.6 13V10.8H2.6V3.4Z"
                stroke="currentColor"
                strokeWidth="1.3"
                strokeLinejoin="round"
              />
            </svg>
            <span>{menuChat.unread ? 'Mark as read' : 'Mark as unread'}</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className="is-danger"
            onClick={() => deleteChat(menuChat)}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="M3.4 4.4h9.2M6.1 4.4V3.2h3.8v1.2M4.6 4.4l.5 8.2h5.8l.5-8.2"
                stroke="currentColor"
                strokeWidth="1.3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span>Delete</span>
          </button>
        </div>
      )}
      {chatNotice && (
        <div className="ide-chat-toast" role="status">
          {chatNotice}
        </div>
      )}
      {profilePanel && (
        <div
          className="ide-profile-panel-backdrop"
          onClick={() => setProfilePanel(null)}
        >
          <div
            className="ide-profile-panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ide-profile-panel-title"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="ide-profile-panel-title">
              {profilePanel === 'ios'
                ? 'Get the iOS App'
                : profilePanel === 'shortcuts'
                  ? 'Keyboard Shortcuts'
                  : 'About VOXDEV AI'}
            </h2>
            {profilePanel === 'ios' ? (
              <p>
                VOXDEV AI is the desktop app already running on this computer. There is no separate
                iOS app to install.
              </p>
            ) : profilePanel === 'shortcuts' ? (
              <ul>
                <li>
                  <span>Settings</span>
                  <span>Ctrl+,</span>
                </li>
                <li>
                  <span>Edit in IDE</span>
                  <span>Ctrl+Shift+N</span>
                </li>
                <li>
                  <span>Split Down</span>
                  <span>Ctrl+Shift+D</span>
                </li>
                <li>
                  <span>Split Right</span>
                  <span>Ctrl+D</span>
                </li>
              </ul>
            ) : (
              <p>
                VOXDEV AI 1.0.0
                <br />
                Signed in as {user.name || user.email}
                {user.name && user.email ? ` (${user.email})` : ''}
              </p>
            )}
            <button type="button" onClick={() => setProfilePanel(null)}>
              Close
            </button>
          </div>
        </div>
      )}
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
