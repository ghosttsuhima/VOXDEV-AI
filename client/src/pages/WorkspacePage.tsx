import React, { useEffect, useRef, useState } from 'react'
import './WorkspacePage.css'
import voxdevLogo from '../assets/voxdev-mark.png'
import { TopMenuBar } from '../components/TopMenuBar'
import { ChatFilterMenu } from '../components/ChatFilterMenu'
import { WorkspacePickerPopover } from '../components/WorkspacePickerPopover'
import { RightFilesPanel } from '../components/RightFilesPanel'
import { SettingsPage, useSettingsNav } from '../components/settings/SettingsPage'
import {
  QueueList,
  RotatingTips,
  SendButton,
  StopButton,
  ToolApprovals,
  UsageSummaryBar
} from '../components/ChatExtras'
import { useChatQueue, type QueuedMessage } from '../hooks/useChatQueue'
import { getSettings, setWindowZoom, updateSettings, type AppSettings } from '../lib/appearance'
import {
  AI_SETTINGS_EVENT,
  confirmAction,
  displayEmail,
  displayName,
  initialComposerMode,
  isSendKey,
  keyboardCaptured,
  matchShortcut,
  rememberMode,
  reportAgentOutcome,
  shortcutFor,
  SHORTCUTS,
  splitVoiceSubmit
} from '../lib/appBehavior'
import { voiceLanguageCode, type ToolCallTrace } from '../../../shared/appPrefs'
import { ChatPlainMessage } from '../components/ChatPlainMessage'
import { ProjectPreview } from '../components/ProjectPreview'
import { ProjectZipCard } from '../components/ProjectZipCard'
import { speechTextFromReply } from '../../../shared/speechText'
import { ComposerAutoPicker } from '../components/ComposerAutoPicker'
import { filterPickerAgents, type TeamPickerAgent } from '../lib/pickerAgents'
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
import { releaseWakeAudio } from '../lib/voxWakeEngine'
import { appendVoiceNote, commandFromVoiceTranscript, heardWakeNote, withoutLiveVoiceNotes } from '../lib/voiceStatusNotes'
import { isWakeKeyword, WAKE_PROMPT } from '../lib/wakePhrase'
import {
  COMMAND_SILENCE_MS,
  FIRST_SILENCE_MS,
  isStopCommand,
  NO_SPEECH_PROMPT,
  SECOND_SILENCE_MS,
  WAKE_TAIL_IGNORE_MS
} from '../lib/voiceCommands'
import { useWordByWordCaption } from '../hooks/useWordByWordCaption'
import { syncComposerTextareaHeight } from '../lib/composerTextarea'
import {
  isSpeaking,
  limitNotice,
  playListenCue,
  speakAssistantReply,
  stopSpeaking,
  releaseCommandAudio,
  startVoiceDictation,
  type VoiceListenHandle,
  type VoicePhase
} from '../lib/voiceAssistant'
import { runWakeVoiceTurn } from '../lib/wakeTurn'

type AgentProvider = 'groq' | 'google' | 'openrouter' | 'nvidia'
type ProjectDownload = { folderName: string; folderPath: string; zipPath: string }
type ProjectPreviewInfo = { url: string; folderName: string; folderPath: string }
type CenterChatMessage = {
  role: 'user' | 'assistant' | 'note' | 'approval'
  text: string
  workedMs?: number
  tools?: ToolCallTrace[]
  approval?: { id: string; path: string; summary: string }
  download?: ProjectDownload
  preview?: ProjectPreviewInfo
  code?: string
}
type AgentLabelMap = { groq: string; google: string; openrouter: string; nvidia: string }
type SavedAgentRow = { id: string; name: string; provider: AgentProvider; model?: string }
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
const LAST_CHAT_KEY = 'voxdev.workspace.lastChat'

function readSavedChats(): SavedChat[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(SAVED_CHATS_KEY) ?? '[]')
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

/** The chat to reopen on launch, when Window Restoration asks for it. */
function readLastChat(): SavedChat | null {
  if (getSettings().windowRestoration === 'default') return null
  try {
    const id = localStorage.getItem(LAST_CHAT_KEY)
    return readSavedChats().find((chat) => chat.id === id) ?? null
  } catch {
    return null
  }
}

const deriveChatTitle = (list: CenterChatMessage[]): string => {
  const firstUser = list.find((m) => m.role === 'user') ?? list[0]
  const text = (firstUser?.text ?? '').replace(/\s+/g, ' ').trim()
  return text.length > 42 ? `${text.slice(0, 42)}…` : text || 'Untitled chat'
}

const DEFAULT_AGENT_LABELS: AgentLabelMap = {
  groq: 'Groq',
  google: 'Google',
  openrouter: 'OpenRouter',
  nvidia: 'NVIDIA'
}

const PROVIDER_FAMILY: AgentLabelMap = DEFAULT_AGENT_LABELS

const toUiProvider = (p: string | undefined | null): AgentProvider =>
  p === 'google' ? 'google' : p === 'openrouter' ? 'openrouter' : p === 'nvidia' ? 'nvidia' : 'groq'

const keyPlaceholder = (p: AgentProvider): string =>
  p === 'groq' ? 'gsk_…' : p === 'openrouter' ? 'sk-or-…' : p === 'nvidia' ? 'nvapi-…' : 'AIza…'

interface WorkspaceUser {
  id: string
  name: string
  email: string
}

interface WorkspacePageProps {
  user: WorkspaceUser
  settings: AppSettings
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
  onSignOut,
  onSendMessage
}) => {
  const settingsNav = useSettingsNav()
  const [profileMenuOpen, setProfileMenuOpen] = useState(false)
  const [profileHelpOpen, setProfileHelpOpen] = useState(false)
  const [profilePanel, setProfilePanel] = useState<'about' | null>(null)
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [rightPanelOpen, setRightPanelOpen] = useState(false)

  const [prompt, setPrompt] = useState('')
  const promptRef = useRef('')
  promptRef.current = prompt
  const [plusOpen, setPlusOpen] = useState(false)
  const [composerMode, setComposerMode] = useState<ComposerMode | null>(initialComposerMode)
  const chooseMode = (mode: ComposerMode | null): void => {
    rememberMode(mode)
    setComposerMode(mode)
  }
  const [composerFiles, setComposerFiles] = useState<ComposerFile[]>([])
  const [composerMcps, setComposerMcps] = useState<ComposerMcp[]>([])
  const [selectedProject, setSelectedProject] = useState('inventory-management')
  const [selectedBranch, setSelectedBranch] = useState('main')
  const [selectedTarget, setSelectedTarget] = useState('This Computer')
  const [provider, setProvider] = useState<AgentProvider>('groq')
  const [selectedModel, setSelectedModel] = useState('Groq')
  const [isVoiceActive, setIsVoiceActive] = useState(false)
  const [voicePhase, setVoicePhase] = useState<VoicePhase>('idle')
  const isVoiceActiveRef = useRef(false)
  const voicePhaseRef = useRef<VoicePhase>('idle')
  const transcribeStartedRef = useRef(0)
  const listenStartedRef = useRef(0)
  isVoiceActiveRef.current = isVoiceActive
  voicePhaseRef.current = voicePhase
  if (voicePhase === 'transcribing') {
    if (!transcribeStartedRef.current) transcribeStartedRef.current = Date.now()
  } else {
    transcribeStartedRef.current = 0
  }
  if (voicePhase === 'listening') {
    if (!listenStartedRef.current) listenStartedRef.current = Date.now()
  } else {
    listenStartedRef.current = 0
  }
  const {
    shown: voiceCaption,
    push: pushCaption,
    reset: resetCaption
  } = useWordByWordCaption()

  useEffect(() => {
    // With submit keywords, the draft grows across several dictations.
    if (!voiceCaption || getSettings().voiceSubmitKeywords.length) return
    setPrompt(voiceCaption)
  }, [voiceCaption])
  const [hasVoiceKey, setHasVoiceKey] = useState(false)
  const [voiceKeyDraft, setVoiceKeyDraft] = useState('')
  const [hasSerperKey, setHasSerperKey] = useState(false)
  const [serperKeyDraft, setSerperKeyDraft] = useState('')
  const [voiceId, setVoiceId] = useState('Ms9OTvWb99V6DwRHZn6q')
  const [voiceProviderLabel, setVoiceProviderLabel] = useState(
    'ElevenLabs'
  )
  const [zoom, setZoom] = useState(100)
  const [layoutMenuOpen, setLayoutMenuOpen] = useState(false)
  const [splitMode, setSplitMode] = useState<'none' | 'down' | 'right'>('none')
  const [restoredChat] = useState(readLastChat)
  const [messages, setMessages] = useState<CenterChatMessage[]>(restoredChat?.messages ?? [])
  const [chatBusy, setChatBusy] = useState(false)
  const [activeChatId, setActiveChatId] = useState<string | null>(restoredChat?.id ?? null)
  const [recentsOpen, setRecentsOpen] = useState(true)
  const [savedChats, setSavedChats] = useState<SavedChat[]>(readSavedChats)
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
  const [hasNvidiaKey, setHasNvidiaKey] = useState(false)
  const [teamApi, setTeamApi] = useState(false)
  const [teamAgents, setTeamAgents] = useState<TeamPickerAgent[]>([])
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
  const silenceRetryRef = useRef(false)
  const haltWorkRef = useRef<() => void>(() => {})
  const voiceModeRef = useRef(false)
  const voiceReplyRef = useRef(false)
  const voiceDoneRef = useRef<(() => void) | null>(null)
  const wakeActionRef = useRef<(phrase?: string) => void>(() => {})
  const wakeBusyRef = useRef(false)
  const speakingRef = useRef(false)
  const voiceTurnBusyRef = useRef(false)
  const resumeWakeIfFreeRef = useRef<() => Promise<void>>(async () => {})
  const resumeWakeWordRef = useRef<() => Promise<void>>(async () => {})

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

  // Keep the open chat saved so Window Restoration can bring it back.
  const keepLastChat = settings.windowRestoration !== 'default'
  useEffect(() => {
    if (!keepLastChat) return
    try {
      if (activeChatId) localStorage.setItem(LAST_CHAT_KEY, activeChatId)
      else localStorage.removeItem(LAST_CHAT_KEY)
    } catch {
      /* storage unavailable */
    }
    if (!messages.some((message) => message.role === 'user')) return
    const title = deriveChatTitle(messages)
    if (activeChatId) {
      setSavedChats((prev) =>
        prev.map((c) =>
          c.id === activeChatId ? { ...c, title: c.renamed ? c.title : title, messages } : c
        )
      )
      return
    }
    const id = `chat-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    setActiveChatId(id)
    setSavedChats((prev) => [{ id, title, messages }, ...prev])
  }, [keepLastChat, messages, activeChatId])

  useEffect(() => {
    setWindowZoom(zoom)
  }, [zoom])
  useEffect(() => () => setWindowZoom(100), [])

  const defaultModeRef = useRef(settings.defaultMode)
  useEffect(() => {
    if (defaultModeRef.current === settings.defaultMode) return
    defaultModeRef.current = settings.defaultMode
    if (!messages.length) setComposerMode(initialComposerMode())
  }, [settings.defaultMode])

  const handleNewChat = (): void => {
    stashCurrentChat()
    chatQueue.clear()
    setComposerMode(initialComposerMode())
    setActiveChatId(null)
    setMessages([])
    setPrompt('')
    setShowKeyForm(false)
    setKeySaveFlash(null)
    requestAnimationFrame(() => promptInputRef.current?.focus())
  }

  const handleOpenChat = (chat: SavedChat): void => {
    stashCurrentChat()
    if (chat.id !== activeChatId) chatQueue.clear()
    setActiveChatId(chat.id)
    setMessages(chat.messages)
    setPrompt('')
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

  const deleteChat = async (chat: SavedChat): Promise<void> => {
    setChatMenu(null)
    const ok = await confirmAction({
      id: 'delete-chat',
      title: 'Delete this chat?',
      body: `“${chat.title}” will be permanently deleted.`,
      confirmLabel: 'Delete',
      danger: true
    })
    if (!ok) return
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

  const hasKeyFor = (p: AgentProvider): boolean => {
    return p === 'groq'
      ? hasGroqKey
      : p === 'google'
        ? hasGoogleKey
        : p === 'nvidia'
          ? hasNvidiaKey
          : hasOpenRouterKey
  }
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
      openrouter: pick('openrouter'),
      nvidia: pick('nvidia')
    }
    setAgentLabels(next)
    return next
  }

  const applySavedAgents = (
    agents?: SavedAgentRow[] | null,
    nextActiveId?: string | null
  ): SavedAgentRow[] => {
    const list = Array.isArray(agents)
      ? agents
          .filter(
            (agent) =>
              agent.provider === 'groq' ||
              agent.provider === 'google' ||
              agent.provider === 'openrouter' ||
              agent.provider === 'nvidia'
          )
          .slice(0, 50)
      : savedAgents
    setSavedAgents(list)
    if (nextActiveId !== undefined) setActiveAgentId(nextActiveId)
    return list
  }

  // Model picker: only Render-ready chat agents a developer or user can actually use.
  const pickerAgents = filterPickerAgents(savedAgents, {
    hasKeyFor: (provider) => hasKeyFor(provider as AgentProvider),
    teamApi,
    teamAgents
  })
  const agentChoices: Array<{
    id: string
    name: string
    provider: AgentProvider
    family: string
    configured: boolean
  }> = pickerAgents.filter((a) => !settings.disabledAgents.includes(a.id)).map((a) => ({
    id: a.id,
    name: a.name,
    provider: a.provider,
    family:
      a.model === 'recursive/flint-v1.1:free'
        ? 'Coding agent'
        : a.model === '~recursive/flint-latest:free'
          ? 'Flint alias'
          : a.model === 'liquid/lfm-3-1.7b:free'
            ? 'Lightweight agent'
            : a.model === 'z-ai/glm-5.3-flash'
              ? 'NVIDIA Build'
              : a.model === 'openai/gpt-oss-120b'
                ? 'Groq'
                : a.model === 'gemini-3.5-flash-lite'
                  ? 'Google'
                  : PROVIDER_FAMILY[a.provider],
    configured: hasKeyFor(a.provider)
  }))

  const applyKeyFlags = (snap: {
    hasGroqKey: boolean
    hasGoogleKey: boolean
    hasOpenRouterKey?: boolean
    hasNvidiaKey?: boolean
    teamApi?: boolean
    teamAgents?: TeamPickerAgent[]
    hasVoiceKey?: boolean
    hasSerperKey?: boolean
    voiceProviderLabel?: string
    voice?: { voiceId?: string }
    agentLabels?: Partial<AgentLabelMap>
    agents?: SavedAgentRow[]
    activeAgentId?: string | null
  }): void => {
    setHasGroqKey(snap.hasGroqKey)
    setHasGoogleKey(snap.hasGoogleKey)
    setHasOpenRouterKey(!!snap.hasOpenRouterKey)
    setHasNvidiaKey(!!snap.hasNvidiaKey)
    if (typeof snap.teamApi === 'boolean') setTeamApi(snap.teamApi)
    if (Array.isArray(snap.teamAgents)) setTeamAgents(snap.teamAgents)
    if (typeof snap.hasVoiceKey === 'boolean') setHasVoiceKey(snap.hasVoiceKey)
    if (typeof snap.hasSerperKey === 'boolean') setHasSerperKey(snap.hasSerperKey)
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
    setShowKeyForm(!teamApi && !hasKeyFor(agent.provider))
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
      hasNvidiaKey?: boolean
      agentLabels?: Partial<AgentLabelMap>
      agents?: SavedAgentRow[]
      activeAgentId?: string | null
      teamApi?: boolean
      teamAgents?: TeamPickerAgent[]
    },
    opts?: { revealKeyForm?: boolean }
  ): void => {
    const uiProvider = toUiProvider(snap.provider)
    setProvider(uiProvider)
    applyKeyFlags(snap)
    const labels = applyAgentLabels(snap.agentLabels)
    const list = applySavedAgents(snap.agents, snap.activeAgentId ?? null)
    const visible = filterPickerAgents(list, {
      hasKeyFor: (provider) => {
        if (provider === 'groq') return snap.hasGroqKey
        if (provider === 'google') return snap.hasGoogleKey
        if (provider === 'nvidia') return !!snap.hasNvidiaKey
        return !!snap.hasOpenRouterKey
      },
      teamApi: snap.teamApi,
      teamAgents: snap.teamAgents
    })
    const active =
      (snap.activeAgentId && visible.find((a) => a.id === snap.activeAgentId)) ||
      visible.find((a) => a.provider === uiProvider) ||
      null
    // Keep the empty new-chat canvas clear. The key form opens from the agent menu or on send.
    if (opts?.revealKeyForm) setShowKeyForm(true)
    else setShowKeyForm(false)
    const display = active?.name || (visible.length ? agentName(uiProvider, labels) : 'Auto')
    if (!active) setActiveAgentId(null)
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
    const reload = (): void => void load()
    window.addEventListener(AI_SETTINGS_EVENT, reload)
    return () => {
      cancelled = true
      window.removeEventListener(AI_SETTINGS_EVENT, reload)
    }
  }, [])

  useEffect(() => {
    if (activeAgentId && settings.disabledAgents.includes(activeAgentId)) selectAuto()
  }, [activeAgentId, settings.disabledAgents])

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
    else setShowKeyForm(!teamApi && !nextHasKey)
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
              : uiProvider === 'nvidia'
                ? !!snap.hasNvidiaKey
                : !!snap.hasOpenRouterKey
        setShowKeyForm(!snap.teamApi && !activeHas)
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
      const nvidiaSaved = snap?.hasNvidiaKey ?? result.hasNvidiaKey ?? hasNvidiaKey
      setHasGroqKey(!!groqSaved)
      setHasGoogleKey(!!googleSaved)
      setHasOpenRouterKey(!!openRouterSaved)
      setHasNvidiaKey(!!nvidiaSaved)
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
      setHasNvidiaKey(provider === 'nvidia' ? false : !!result?.hasNvidiaKey)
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
      if (provider !== 'nvidia' && result?.hasNvidiaKey) keptParts.push(agentName('nvidia'))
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
    window.setTimeout(() => {
      if (
        voiceTurnBusyRef.current ||
        chatBusyRef.current ||
        speakingRef.current ||
        isSpeaking() ||
        voiceListenRef.current ||
        voiceReplyRef.current ||
        wakeBusyRef.current
      ) {
        return
      }
      void resumeWakeIfFreeRef.current()
    }, 200)
  }

  /** Halt TTS, command listen, and any running task. STOP uses this path. */
  const haltRunningWork = (): Promise<void> => {
    chatQueue.hold()
    silenceRetryRef.current = false
    stopSpeaking()
    voiceListenRef.current?.cancel()
    voiceListenRef.current = null
    speakingRef.current = false
    voiceReplyRef.current = false
    voiceModeRef.current = false
    voiceTurnBusyRef.current = false
    chatBusyRef.current = false
    setChatBusy(false)
    setIsVoiceActive(false)
    setVoicePhase('idle')
    const aborted = Promise.resolve(window.electronAPI?.aiAbort?.()).then(
      () => undefined,
      () => undefined
    )
    setMessages((current) => [...withoutLiveVoiceNotes(current), { role: 'note', text: 'Stopped.' }])
    finishVoiceTurn()
    releaseCommandAudio()
    releaseWakeAudio()
    void resumeWakeWordRef.current()
    return aborted
  }

  const chatQueue = useChatQueue({
    busy: chatBusy,
    isBusy: () => chatBusyRef.current,
    send: (message) => {
      voiceReplyRef.current = false
      return handleSubmit(message.text, undefined, message)
    },
    stop: () => haltRunningWork()
  })
  haltWorkRef.current = haltRunningWork

  /** Halt TTS playback and/or cancel listen/transcribe so the user can talk again. */
  const stopVoiceActivity = (): void => {
    haltRunningWork()
  }

  const speakReply = async (replyText: string): Promise<void> => {
    if (!getSettings().voiceChat || !voiceReplyRef.current) return
    if (!speechTextFromReply(replyText)) {
      voiceReplyRef.current = false
      return
    }
    speakingRef.current = true
    setVoicePhase('speaking')
    const spoken = await speakAssistantReply(replyText, voiceId || settings.agentVoiceName)
    speakingRef.current = false
    voiceReplyRef.current = false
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

  const handleSubmit = (
    overrideText?: string,
    attached?: ComposerFile[],
    queued?: QueuedMessage
  ): Promise<void> => {
    const sendingFiles = attached !== undefined
    const fromComposer = overrideText === undefined || sendingFiles
    const typed = (sendingFiles ? prompt : (overrideText ?? prompt)).trim()
    const raw =
      typed ||
      (fromComposer && (sendingFiles || composerFiles.length > 0)
        ? 'Read the attached file and respond based on its contents.'
        : '')
    if (!raw) return Promise.resolve()
    if (isStopCommand(raw)) {
      if (fromComposer) setPrompt('')
      haltWorkRef.current()
      return Promise.resolve()
    }
    if (/^(?:vox\s*dev|voxdev)$/i.test(raw.trim())) {
      return Promise.resolve()
    }
    if (fromComposer && !chatBusyRef.current) voiceReplyRef.current = false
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
    const question = queued ? queued.question : fromComposer ? buildComposerQuestion(raw, extras) : raw
    onSendMessage?.({
      prompt: text,
      project: selectedProject,
      branch: selectedBranch,
      target: selectedTarget,
      model: selectedModel
    })
    // A queued message must not wipe what the user is typing now.
    if (!queued) setPrompt('')
    if (fromComposer) {
      setComposerFiles([])
      setComposerMcps([])
      setPlusOpen(false)
    }

    if (chatBusyRef.current) {
      chatQueue.enqueue(text, question)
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

    if (!hasActiveKey) {
      if (!teamApi) setShowKeyForm(true)
      setMessages((current) => [
        ...current,
        {
          role: 'note',
          text: teamApi
            ? `${agentName(provider)} team server par ready nahi hai.`
            : `Paste your ${agentName(provider)} API key in Add API key above (in this app only), then Save.`
        }
      ])
      return Promise.resolve()
    }

    chatBusyRef.current = true
    setChatBusy(true)
    if (!voiceReplyRef.current) void window.electronAPI?.wakeStopListen?.()
    const startedAt = performance.now()
    const isCurrent = chatQueue.beginTurn()
    return (async () => {
      let pendingSpeech = ''
      try {
        const result = await window.electronAPI!.aiAsk!({
          question,
          file: null,
          model: resolveChatModel(selectedModel),
          provider
        })
        if (!isCurrent()) return
        reportAgentOutcome(result)
        const workedMs = Math.round(performance.now() - startedAt)
        if (!result.ok) {
          if (/api key|auth failed/i.test(result.error)) setShowKeyForm(true)
          setMessages((current) =>
            result.error === 'Stopped.' && current[current.length - 1]?.text === 'Stopped.'
              ? current
              : [...current, { role: 'note', text: result.error }]
          )
          return
        }
        if (result.switchedTo) {
          setProvider(result.switchedTo.provider)
          setActiveAgentId(result.switchedTo.id)
          setSelectedModel(result.switchedTo.name)
          if (getSettings().warningNotifications) setMessages((current) => [
            ...current,
            {
              role: 'note',
              text: `Token limit exceed ho gayi. ${result.switchedFrom?.name || 'Agent'} se ${result.switchedTo?.name} par switch kar diya.`
            }
          ])
        }
        if (result.approval) {
          setMessages((current) => [
            ...current,
            {
              role: 'approval',
              text: result.text || 'Yeh task approval ka wait kar raha hai.',
              approval: result.approval,
              workedMs,
              tools: result.tools
            }
          ])
          pendingSpeech = result.text || ''
        } else {
          const reply = result.text || '(empty reply)'
          setMessages((current) => [
            ...current,
            { role: 'assistant', text: reply, workedMs, tools: result.tools, download: result.download, preview: result.preview, code: result.code }
          ])
          pendingSpeech = reply
        }
      } catch (error) {
        if (!isCurrent()) return
        const message = error instanceof Error ? error.message : String(error)
        reportAgentOutcome({ ok: false, error: message })
        setMessages((current) => [...current, { role: 'note', text: message }])
      } finally {
        chatBusyRef.current = false
        setChatBusy(false)
        chatQueue.endTurn()
      }
      if (!isCurrent()) return
      if (pendingSpeech) await speakReply(pendingSpeech)
      else voiceReplyRef.current = false
      releaseCommandAudio()
      releaseWakeAudio()
      if (!voiceListenRef.current && !speakingRef.current && !isSpeaking()) {
        void resumeWakeIfFreeRef.current()
      }
    })()
  }

  const approveTask = async (id: string): Promise<void> => {
    if (!window.electronAPI?.aiApproveTask) return
    setMessages((current) => current.filter((message) => message.role !== 'approval' || message.approval?.id !== id))
    const result = await window.electronAPI.aiApproveTask({ id })
    reportAgentOutcome(result)
    if (!result.ok) {
      setMessages((current) => [...current, { role: 'note', text: result.error }])
      return
    }
    setMessages((current) => [
      ...current,
      { role: 'assistant', text: result.text || 'Task complete.', tools: result.tools, download: result.download, preview: result.preview, code: result.code }
    ])
  }

  const downloadProject = async (download: ProjectDownload): Promise<void> => {
    if (!window.electronAPI?.aiDownloadProject) return
    const result = await window.electronAPI.aiDownloadProject({
      zipPath: download.zipPath,
      folderName: download.folderName
    })
    if (!result.ok) {
      setMessages((current) => [...current, { role: 'note', text: result.error }])
      return
    }
    setMessages((current) => [...current, { role: 'note', text: 'Download save ho gaya.' }])
  }

  const rejectTask = async (id: string): Promise<void> => {
    if (!window.electronAPI?.aiRejectTask) return
    const result = await window.electronAPI.aiRejectTask({ id })
    setMessages((current) => [
      ...current.filter((message) => message.role !== 'approval' || message.approval?.id !== id),
      { role: 'note', text: result.ok ? result.text : result.error }
    ])
  }

  const toggleVoiceMode = async (opts?: { fromWake?: boolean; secondListen?: boolean }): Promise<void> => {
    if (!getSettings().voiceChat) return
    if (!opts?.fromWake && isVoiceActiveRef.current && voicePhaseRef.current === 'listening') {
      voiceListenRef.current?.stop()
      return
    }
    if (
      voiceTurnBusyRef.current ||
      voicePhaseRef.current === 'transcribing' ||
      speakingRef.current ||
      isSpeaking()
    ) {
      return
    }
    if (!opts?.fromWake) {
      if (getSettings().wakeWord) {
        setMessages((current) => appendVoiceNote(current, WAKE_PROMPT))
        return
      }
      wakeListenRetryRef.current = 0
      silenceRetryRef.current = false
      return toggleVoiceMode({ fromWake: true })
    }

    stopSpeaking()
    await pauseWakeWord()

    voiceTurnBusyRef.current = true
    voiceModeRef.current = true
    setIsVoiceActive(true)
    resetCaption()
    setVoicePhase('listening')
    setMessages((current) => [...current, { role: 'note', text: 'Listening...' }])
    if (settings.voiceFeedbackSounds) void playListenCue()

    const listenPromise = Promise.resolve(startVoiceDictation({
      lang: voiceLanguageCode(getSettings().voiceLanguage) ?? 'Auto',
      silenceMs: COMMAND_SILENCE_MS,
      noSpeechMs: opts?.secondListen ? SECOND_SILENCE_MS : FIRST_SILENCE_MS,
      ignoreSpeechMs: opts?.secondListen || !getSettings().wakeWord ? 80 : WAKE_TAIL_IGNORE_MS,
      onPhase: (phase) => {
        setVoicePhase(phase)
        if (phase === 'transcribing') {
          setMessages((current) => [...current, { role: 'note', text: 'Transcribing…' }])
        }
      },
      onPartial: (partial) => {
        if (partial && partial !== 'Transcribing…') pushCaption(partial)
      },
      onFinal: (rawText) => {
        if (isStopCommand(rawText)) {
          haltWorkRef.current()
          return
        }
        const finalText = commandFromVoiceTranscript(rawText)
        if (isStopCommand(finalText)) {
          haltWorkRef.current()
          return
        }
        if (!finalText) {
          resetCaption()
          stopVoiceListen()
          voiceListenRef.current = null
          if (wakeListenRetryRef.current < 2) {
            wakeListenRetryRef.current += 1
            voiceTurnBusyRef.current = false
            setIsVoiceActive(false)
            void toggleVoiceMode({ fromWake: true, secondListen: true })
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
        const dictated = splitVoiceSubmit(
          getSettings().voiceSubmitKeywords.length ? `${promptRef.current} ${finalText}`.trim() : finalText
        )
        if (!dictated.send || !dictated.text) {
          stopVoiceListen()
          resetCaption()
          setVoicePhase('idle')
          setPrompt(dictated.text)
          endVoiceTurn()
          requestAnimationFrame(() => promptInputRef.current?.focus())
          return
        }
        pushCaption(dictated.text)
        stopVoiceListen()
        setIsVoiceActive(false)
        setPrompt(dictated.text)
        voiceReplyRef.current = true
        void (async () => {
          try {
            await handleSubmit(dictated.text)
          } finally {
            if (!chatBusyRef.current) voiceReplyRef.current = false
            resetCaption()
            endVoiceTurn()
          }
        })()
      },
      onNoSpeech: () => {
        resetCaption()
        if (!opts.secondListen && !silenceRetryRef.current) {
          silenceRetryRef.current = true
          setVoicePhase('listening')
          setMessages((current) => [...current, { role: 'note', text: NO_SPEECH_PROMPT }])
          void (async () => {
            if (!silenceRetryRef.current) return
            setVoicePhase('idle')
            voiceTurnBusyRef.current = false
            setIsVoiceActive(false)
            await pauseWakeWord()
            await toggleVoiceMode({ fromWake: true, secondListen: true })
            if (!voiceListenRef.current) {
              setMessages((current) => [...current, { role: 'note', text: 'Voice stopped.' }])
              endVoiceTurn()
            }
          })()
          return
        }
        silenceRetryRef.current = false
        setVoicePhase('idle')
        setMessages((current) => [...current, { role: 'note', text: 'Voice stopped.' }])
        endVoiceTurn()
      },
      onError: (message) => {
        stopVoiceListen()
        resetCaption()
        setVoicePhase('idle')
        const shown = limitNotice(message)
        if (shown) setMessages((current) => [...current, { role: 'note', text: shown }])
        endVoiceTurn()
      },
      onEnd: () => {
        voiceListenRef.current = null
        setIsVoiceActive(false)
        if (silenceRetryRef.current) return
        if (
          voiceTurnBusyRef.current &&
          !speakingRef.current &&
          !chatBusyRef.current &&
          !voiceReplyRef.current
        ) {
          setVoicePhase('idle')
          endVoiceTurn()
          return
        }
        if (!voiceTurnBusyRef.current) {
          setVoicePhase((p) => (p === 'speaking' ? p : 'idle'))
        }
      }
    }))
    const handle = await listenPromise

    if ('error' in handle) {
      setVoicePhase('idle')
      setMessages((current) => [...current, { role: 'note', text: handle.error }])
      endVoiceTurn()
      return
    }
    voiceListenRef.current = handle
  }

  const { status: wakeStatus, pause: pauseWakeWord, resume: resumeWakeWord } = useWakeWord({
    enabled: settings.voiceChat && settings.wakeWord,
    onDetected: (payload) => {
      if (!isWakeKeyword(payload.keyword)) return
      if (
        wakeBusyRef.current ||
        voiceTurnBusyRef.current ||
        chatBusyRef.current ||
        speakingRef.current ||
        isSpeaking() ||
        voiceReplyRef.current ||
        voiceListenRef.current
      ) {
        return
      }
      wakeActionRef.current(payload.keyword)
    },
    onStop: () => {
      if (speakingRef.current || isSpeaking()) return
      haltWorkRef.current()
    },
    onError: (message) => {
      if (!getSettings().warningNotifications) return
      setMessages((current) => appendVoiceNote(current, `Wake word: ${message}`))
    }
  })

  const resumeWakeIfFree = async (): Promise<void> => {
    if (
      speakingRef.current ||
      isSpeaking() ||
      voiceTurnBusyRef.current ||
      voiceListenRef.current ||
      voiceReplyRef.current
    ) {
      return
    }
    if (chatBusyRef.current) {
      await window.electronAPI?.wakeStopListen?.()
      return
    }
    await resumeWakeWord()
  }
  resumeWakeIfFreeRef.current = resumeWakeIfFree
  resumeWakeWordRef.current = resumeWakeWord

  /** "Voxdev" → free the mic → run one STT command → resume wake-word listening. */
  const runVoiceCommandFromWake = async (phrase?: string): Promise<void> => {
    await runWakeVoiceTurn({
      phrase,
      snapshot: () => ({
        listening: !!voiceListenRef.current,
        wakeBusy: wakeBusyRef.current,
        chatBusy: chatBusyRef.current,
        speaking: speakingRef.current || isSpeaking(),
        replyPending: voiceReplyRef.current,
        idle: voicePhaseRef.current === 'idle'
      }),
      clearStuck: () => {
        wakeBusyRef.current = false
        voiceTurnBusyRef.current = false
        finishVoiceTurn()
      },
      setWakeBusy: (value) => {
        wakeBusyRef.current = value
      },
      resetRetries: () => {
        wakeListenRetryRef.current = 0
        silenceRetryRef.current = false
      },
      pauseWake: () => pauseWakeWord(),
      addHeardNote: (heard) => {
        setMessages((current) => [...current, { role: 'note', text: heardWakeNote(heard) }])
      },
      startCommandListen: () =>
        new Promise<void>((resolve) => {
          voiceDoneRef.current = resolve
          void toggleVoiceMode({ fromWake: true }).then(() => {
            if (
              !voiceListenRef.current &&
              !chatBusyRef.current &&
              !speakingRef.current &&
              !voiceTurnBusyRef.current
            ) {
              finishVoiceTurn()
            }
          })
        }),
      resumeIfFree: () => resumeWakeIfFreeRef.current()
    })
  }

  useEffect(() => {
    wakeActionRef.current = (phrase?: string) => void runVoiceCommandFromWake(phrase)
  })

  useEffect(() => {
    return () => {
      voiceModeRef.current = false
      voiceReplyRef.current = false
      stopSpeaking()
      voiceListenRef.current?.cancel()
      voiceListenRef.current = null
    }
  }, [])

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (voicePhaseRef.current === 'transcribing') {
        const started = transcribeStartedRef.current
        if (started && Date.now() - started > 14000) {
          voiceListenRef.current?.cancel()
          voiceListenRef.current = null
          voiceReplyRef.current = false
          setVoicePhase('idle')
          setIsVoiceActive(false)
          endVoiceTurn()
        }
        return
      }
      if (voicePhaseRef.current === 'listening') {
        const started = listenStartedRef.current
        if (started && Date.now() - started > 20000) {
          voiceListenRef.current?.cancel()
          voiceListenRef.current = null
          voiceReplyRef.current = false
          setVoicePhase('idle')
          setIsVoiceActive(false)
          endVoiceTurn()
        }
        return
      }
      if (
        voiceListenRef.current ||
        chatBusyRef.current ||
        speakingRef.current ||
        isSpeaking() ||
        voiceReplyRef.current ||
        voiceTurnBusyRef.current ||
        wakeBusyRef.current
      ) {
        return
      }
      if (wakeStatus === 'paused') void resumeWakeIfFreeRef.current()
    }, 2000)
    return () => window.clearInterval(timer)
  }, [wakeStatus])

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

  const saveSerperKey = async (): Promise<void> => {
    const key = serperKeyDraft.trim()
    if (!key || !window.electronAPI?.aiSettingsSetSerperKey) return
    const result = await window.electronAPI.aiSettingsSetSerperKey({ key })
    setSerperKeyDraft('')
    if (result.ok) {
      setHasSerperKey(!!result.hasSerperKey)
      flashKeySaved('Serper web search key saved (encrypted).')
    } else {
      setMessages((current) => [
        ...current,
        { role: 'note', text: result.error || 'Serper key save failed' }
      ])
    }
  }

  // Chronological chat: oldest at top, newest at bottom — pin viewport to latest.
  useEffect(() => {
    if (settingsNav.open) return
    scrollChatToBottom()
    syncComposerTextareaHeight(promptInputRef.current, 140)
  }, [messages, chatBusy, settingsNav.open])

  // Empty new chat matches the home composer: Tab focuses it, same as "Plan New Idea".
  useEffect(() => {
    const onTab = (event: KeyboardEvent): void => {
      if (event.key !== 'Tab' || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) {
        return
      }
      if (messages.length > 0 || chatBusy || settingsNav.open || keyboardCaptured()) return
      const el = event.target as HTMLElement | null
      if (el?.closest('input, textarea, select, button, a, [contenteditable="true"]')) return
      event.preventDefault()
      promptInputRef.current?.focus()
    }
    window.addEventListener('keydown', onTab)
    return () => window.removeEventListener('keydown', onTab)
  }, [messages.length, chatBusy, settingsNav.open])

  useEffect(() => {
    const id = requestAnimationFrame(() => promptInputRef.current?.focus())
    return () => cancelAnimationFrame(id)
  }, [])

  useEffect(() => {
    syncComposerTextareaHeight(promptInputRef.current, 140)
  }, [prompt, composerMode, composerMcps.length])

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>): void => {
    if (isSendKey(e)) {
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
        setMessages((current) => [
          ...current,
          { role: 'note', text: 'IDE needs the Electron app. Open VOXDEV from the desktop window.' }
        ])
      }
    })()
  }

  const openSettings = (tab?: string): void => {
    setProfileMenuOpen(false)
    setProfileHelpOpen(false)
    setProfilePanel(null)
    setChatMenu(null)
    settingsNav.show(tab)
  }

  const runCommand = (id: string): void => {
    const leaveSettings = (): void => settingsNav.hide()
    switch (id) {
      case 'settings':
      case 'settings-alt':
        openSettings()
        break
      case 'shortcuts':
        openSettings('shortcuts')
        break
      case 'zoom-in':
        setZoom((value) => Math.min(150, value + 10))
        break
      case 'zoom-out':
        setZoom((value) => Math.max(70, value - 10))
        break
      case 'zoom-reset':
        setZoom(100)
        break
      case 'new-chat':
        leaveSettings()
        handleNewChat()
        break
      case 'open-ide':
        onEditInIDE()
        break
      case 'files':
        leaveSettings()
        setRightPanelOpen((open) => !open)
        break
      case 'sidebar':
        leaveSettings()
        setSidebarOpen((open) => !open)
        break
      case 'split-down':
        leaveSettings()
        setSplitMode('down')
        break
      case 'split-right':
        leaveSettings()
        setSplitMode('right')
        break
    }
  }

  const onWindowKeyRef = useRef<(event: KeyboardEvent) => void>(() => {})
  onWindowKeyRef.current = (event) => {
    if (keyboardCaptured()) return
    if (event.key === 'Escape') {
      setProfileMenuOpen(false)
      setProfileHelpOpen(false)
      setProfilePanel(null)
      return
    }
    const id = matchShortcut(event, 'home')
    if (!id) return
    const target = event.target as HTMLElement | null
    if (id === 'split-right' && (target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA')) return
    event.preventDefault()
    runCommand(id)
  }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => onWindowKeyRef.current(event)
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const userLabel = displayName(user, settings.hideEmail)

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
            statusBarVisible={settings.homeStatusBar}
            onToggleStatusBar={() => updateSettings({ homeStatusBar: !settings.homeStatusBar })}
            onMenuAction={(actionId) => {
              const command = SHORTCUTS.find((item) => item.menu?.includes(actionId))
              if (command) runCommand(command.id)
              else if (actionId === 'help:about') setProfilePanel('about')
              else if (actionId === 'help:check-updates') openSettings('beta')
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

      {settingsNav.open && (
        <SettingsPage
          scope="home"
          target={settingsNav.target}
          account={user}
          onClose={settingsNav.hide}
          onSignOut={onSignOut}
        />
      )}

      {/* Main Split Body */}
      <div className="ide-body" style={settingsNav.open ? { display: 'none' } : undefined}>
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
                  className="ide-nav__item is-active"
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

                <button type="button" className="ide-source-btn" onClick={() => openSettings('git-prs')}>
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
                    title={`Signed in as ${userLabel}`}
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
                    <span className="ide-profile-email">{userLabel}</span>
                  </button>
                  {profileMenuOpen && (
                    <div className="ide-profile-menu" role="menu" aria-label="Account">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          openSettings()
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
                        <span className="ide-profile-menu__hint">{shortcutFor('settings', settings.shortcuts)}</span>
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
                                openSettings('shortcuts')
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
                        matching provider tab (Groq / Google / OpenRouter / NVIDIA). The agent name alone does not
                        choose the API. OpenRouter keys start with <code>sk-or-</code>. NVIDIA Build keys start with <code>nvapi-</code>. Saving one never
                        removes the others. Encrypted in userData/ai-settings/agent-keys + gitignored{' '}
                        <code>.voxdev/secrets/agent-keys</code>, named after each agent.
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
                        <button
                          type="button"
                          className={provider === 'nvidia' ? 'is-active' : ''}
                          onClick={() => void selectProvider('nvidia', { fromKeyForm: true })}
                        >
                          {agentName('nvidia')} {hasNvidiaKey ? '✓' : ''}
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
                        placeholder="sk-or-v1…"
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
                      <strong>Web search</strong>
                      <p>
                        Search is Electron app se DuckDuckGo par chalti hai. Serper key optional
                        fallback hai. Chat mein key mat paste karo.
                        {hasSerperKey ? ' Fallback key on file.' : ' Fallback key missing.'}
                      </p>
                      <label className="ide-center-keyform__label" htmlFor="ide-home-serper-key">
                        Serper API key
                      </label>
                      <input
                        id="ide-home-serper-key"
                        type="password"
                        autoComplete="off"
                        spellCheck={false}
                        placeholder="Serper API key"
                        value={serperKeyDraft}
                        onChange={(event) => setSerperKeyDraft(event.target.value)}
                        onPaste={(event) => {
                          const pasted = event.clipboardData.getData('text')
                          if (pasted) {
                            event.preventDefault()
                            setSerperKeyDraft(pasted.trim())
                          }
                        }}
                      />
                      <div className="ide-center-keyform__actions">
                        <button type="button" onClick={() => void saveSerperKey()}>
                          Save Serper key
                        </button>
                        {hasSerperKey && (
                          <button
                            type="button"
                            onClick={() => {
                              void window.electronAPI?.aiSettingsClearSerperKey?.().then((snap) => {
                                if (snap) applyKeyFlags(snap)
                              })
                            }}
                          >
                            Clear Serper key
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
                  {!teamApi && !showKeyForm && !keySaveFlash && (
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
                  {messages.map((message, index) =>
                    message.role === 'approval' && message.approval ? (
                      <div key={`approval-${message.approval.id}-${index}`} className="ide-center-approval">
                        <ChatPlainMessage
                          role="assistant"
                          text={message.text}
                          workedMs={message.workedMs}
                          tools={message.tools}
                          className="ide-center-msg ide-center-msg--assistant"
                          data-chat-index={index}
                          actions={false}
                        />
                        <div className="ide-center-approval__actions">
                          <button type="button" onClick={() => void approveTask(message.approval!.id)}>
                            Approve
                          </button>
                          <button type="button" onClick={() => void rejectTask(message.approval!.id)}>
                            Reject
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div key={`m-${index}-${message.role}`}>
                        <ChatPlainMessage
                          role={message.role === 'approval' ? 'assistant' : message.role}
                          text={message.text}
                          workedMs={message.workedMs}
                          tools={message.tools}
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
                        {message.preview ? (
                          <ProjectPreview url={message.preview.url} title={message.preview.folderName} />
                        ) : null}
                        {message.code ? (
                          <ChatPlainMessage role="assistant" text={message.code} actions={false} />
                        ) : null}
                        {message.download ? (
                          <ProjectZipCard
                            name={message.download.folderName}
                            onDownload={() => void downloadProject(message.download!)}
                          />
                        ) : null}
                      </div>
                    )
                  )}
                  {chatBusy && (
                    <ChatPlainMessage role="note" text="Thinking…" className="ide-center-msg ide-center-msg--note" />
                  )}
                  <div ref={messagesEndRef} data-chat-end="" />
                  </div>
                </div>
                {!teamApi && !isEmptyChat && !showKeyForm && !keySaveFlash && (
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
                <ToolApprovals onShow={settingsNav.hide} />
                <QueueList
                  queue={chatQueue.queue}
                  paused={chatQueue.paused}
                  onSend={chatQueue.sendNow}
                  onRemove={chatQueue.remove}
                  onResume={chatQueue.resume}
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
                      chatBusy
                        ? 'Add a follow-up'
                        : isEmptyChat
                          ? 'Plan, Build, / for skills, @ for context'
                          : 'Plan, @ for context, / for commands'
                    }
                    value={prompt}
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
                    onClearMode={() => chooseMode(null)}
                    onRemoveMcp={(id) =>
                      setComposerMcps((current) => current.filter((mcp) => mcp.id !== id))
                    }
                  />
                  <div className="ide-prompt-toolbar">
                  <ComposerPlusMenu
                    open={plusOpen}
                    mode={composerMode}
                    onClose={() => setPlusOpen(false)}
                    onSelectMode={chooseMode}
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
                        onAddKey={
                          teamApi
                            ? undefined
                            : () => {
                                setLabelDraft(agentName(provider))
                                setShowKeyForm(true)
                              }
                        }
                      />

                      {/* Mic Icon */}
                      {settings.voiceChat && (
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
                      )}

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

                      {chatBusy && voicePhase === 'idle' && !prompt.trim() ? (
                        <StopButton onStop={() => void haltRunningWork()} />
                      ) : chatBusy && voicePhase === 'idle' ? (
                        <SendButton onSend={() => void handleSubmit()} />
                      ) : !settings.voiceChat ? (
                        <SendButton
                          disabled={!prompt.trim() && !composerFiles.length}
                          onSend={() => void handleSubmit()}
                        />
                      ) : (
                        <VoxdevWave
                          state={voiceButtonState}
                          size={30}
                          onClick={() => {
                            if (prompt.trim() && voicePhase === 'idle') handleSubmit()
                            else void toggleVoiceMode()
                          }}
                        />
                      )}
                  </div>
                  </div>
                </div>

                <UsageSummaryBar />
                <div className="ide-below-composer">
                  <button
                    type="button"
                    className="ide-plan-idea-btn"
                    onClick={() => promptInputRef.current?.focus()}
                  >
                    <span>Plan New Idea</span>
                    <kbd>Tab</kbd>
                  </button>
                  <button type="button" className="ide-connect-repos-btn" onClick={() => openSettings('git-prs')}>
                    <svg width="15" height="15" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                      <path d="M8 0.5C3.85 0.5 0.5 3.85 0.5 8c0 3.31 2.15 6.12 5.13 7.11.38.07.52-.16.52-.36 0-.18-.01-.77-.01-1.4-2.09.45-2.53-.89-2.53-.89-.34-.87-.83-1.1-.83-1.1-.68-.46.05-.45.05-.45.75.05 1.15.77 1.15.77.67 1.14 1.75.81 2.18.62.07-.48.26-.81.47-1-1.67-.19-3.42-.83-3.42-3.71 0-.82.29-1.49.77-2.02-.08-.19-.33-.96.07-2 0 0 .63-.2 2.06.77.6-.17 1.24-.25 1.88-.25s1.28.08 1.88.25c1.43-.97 2.06-.77 2.06-.77.4 1.04.15 1.81.07 2 .48.53.77 1.2.77 2.02 0 2.89-1.76 3.52-3.43 3.71.27.23.51.69.51 1.39 0 1-.01 1.81-.01 2.06 0 .2.14.43.52.36C13.35 14.12 15.5 11.31 15.5 8c0-4.15-3.35-7.5-7.5-7.5z" />
                    </svg>
                    <span>Connect Your Repos</span>
                  </button>
                </div>
                {isEmptyChat && <RotatingTips scope="home" />}
              </div>
              {splitMode !== 'none' && (
                <div className="ide-split-pane">
                  {splitMode === 'down' ? 'Split down' : 'Split right'}
                </div>
              )}
            </div>
        </main>

        {rightPanelOpen && (
          <RightFilesPanel
            projectPath={`C:\\Projects\\${selectedProject}`}
            onClose={() => setRightPanelOpen(false)}
          />
        )}
      </div>
      {settings.homeStatusBar && (
        <footer className="vox-statusbar" aria-label="Status bar">
          <div>
            <span>{chatBusy ? 'Agent working…' : 'Ready'}</span>
            <span>{selectedProject}</span>
          </div>
          <div>
            <button type="button" onClick={() => openSettings('models')}>
              {activeAgentId ? selectedModel : 'Auto'}
            </button>
            <button type="button" onClick={() => openSettings('voice')}>
              Voice {settings.voiceChat ? 'on' : 'off'}
            </button>
            {zoom !== 100 && (
              <button type="button" title="Reset zoom" onClick={() => setZoom(100)}>
                {zoom}%
              </button>
            )}
          </div>
        </footer>
      )}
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
            onClick={() => void deleteChat(menuChat)}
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
            <h2 id="ide-profile-panel-title">About VOXDEV AI</h2>
            <p>
              VOXDEV AI 1.0.0
              <br />
              Signed in as {userLabel}
              {user.name && user.email ? ` (${displayEmail(user.email, settings.hideEmail)})` : ''}
            </p>
            <button type="button" onClick={() => setProfilePanel(null)}>
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

export default WorkspacePage
