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
import { syncComposerTextareaHeight } from '../lib/composerTextarea'
import {
  ensureMicrophoneAccess,
  speakAssistantReply,
  startVoiceDictation,
  stopSpeaking,
  type VoiceListenHandle,
  type VoicePhase
} from '../lib/voiceAssistant'

type NavTab = 'new-chat' | 'automations' | 'customize'
type AgentProvider = 'groq' | 'google' | 'openrouter'
type CenterChatMessage = { role: 'user' | 'assistant' | 'note'; text: string }
type AgentLabelMap = { groq: string; google: string; openrouter: string }
type SavedAgentRow = { id: string; name: string; provider: AgentProvider }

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
  const [activeNav, setActiveNav] = useState<NavTab>('new-chat')
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [rightPanelOpen, setRightPanelOpen] = useState(false)

  const [prompt, setPrompt] = useState('')
  const [selectedProject, setSelectedProject] = useState('inventory-management')
  const [selectedBranch, setSelectedBranch] = useState('main')
  const [selectedTarget, setSelectedTarget] = useState('This Computer')
  const [provider, setProvider] = useState<AgentProvider>('groq')
  const [selectedModel, setSelectedModel] = useState('Groq')
  const [isVoiceActive, setIsVoiceActive] = useState(false)
  const [voicePhase, setVoicePhase] = useState<VoicePhase>('idle')
  const [hasVoiceKey, setHasVoiceKey] = useState(false)
  const [voiceKeyDraft, setVoiceKeyDraft] = useState('')
  const [voiceId, setVoiceId] = useState('nadine')
  const [voiceProviderLabel, setVoiceProviderLabel] = useState(
    'HeyGen Voice Turbo (via OpenRouter)'
  )
  const [statusBarVisible, setStatusBarVisible] = useState(true)
  const [layoutMenuOpen, setLayoutMenuOpen] = useState(false)
  const [splitMode, setSplitMode] = useState<'none' | 'down' | 'right'>('none')
  const [messages, setMessages] = useState<CenterChatMessage[]>([])
  const [chatBusy, setChatBusy] = useState(false)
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
  const voiceModeRef = useRef(false)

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
    return () => {
      if (keySaveFlashTimerRef.current) clearTimeout(keySaveFlashTimerRef.current)
    }
  }, [])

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
  const targets = ['This Computer', 'Remote SSH', 'Cloud Sandbox']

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

  const activeSaved =
    (activeAgentId && savedAgents.find((a) => a.id === activeAgentId)) ||
    savedAgents.find((a) => a.provider === provider) ||
    null
  const selectedAgentLabel = activeSaved?.name || agentName(provider)

  const applyKeyFlags = (snap: {
    hasGroqKey: boolean
    hasGoogleKey: boolean
    hasOpenRouterKey?: boolean
    hasVoiceKey?: boolean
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
    const list = applySavedAgents(snap.agents, snap.activeAgentId ?? null)
    const active =
      (snap.activeAgentId && list.find((a) => a.id === snap.activeAgentId)) ||
      list.find((a) => a.provider === uiProvider) ||
      null
    const activeHasKey =
      uiProvider === 'groq'
        ? snap.hasGroqKey
        : uiProvider === 'google'
          ? snap.hasGoogleKey
          : !!snap.hasOpenRouterKey
    if (opts?.revealKeyForm) setShowKeyForm(true)
    else setShowKeyForm(!activeHasKey)
    const display = active?.name || agentName(uiProvider, labels)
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
    voiceModeRef.current = false
    setIsVoiceActive(false)
    setVoicePhase('idle')
    setMessages((current) => [...current, { role: 'note', text: 'Voice stopped.' }])
  }

  const speakReply = async (replyText: string): Promise<void> => {
    if (!settings.voiceChat || !voiceModeRef.current) return
    setVoicePhase('speaking')
    const spoken = await speakAssistantReply(replyText, voiceId || settings.agentVoiceName)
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

  const handleSubmit = (overrideText?: string): void => {
    const text = (overrideText ?? prompt).trim()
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
          text: `Paste your ${agentName(provider)} API key in Add API key above (in this app only), then Save.`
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
        const reply = result.text || '(empty reply)'
        setMessages((current) => [...current, { role: 'assistant', text: reply }])
        await speakReply(reply)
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

  const toggleVoiceMode = async (): Promise<void> => {
    // Second click while recording → stop & transcribe (cloud STT).
    if (isVoiceActive && voicePhase === 'listening') {
      voiceListenRef.current?.stop()
      return
    }
    if (voicePhase === 'transcribing' || voicePhase === 'speaking') return

    const mic = await ensureMicrophoneAccess()
    if (!mic.ok) {
      setMessages((current) => [
        ...current,
        { role: 'note', text: mic.error || 'Microphone unavailable' }
      ])
      return
    }

    const sttStatus = await window.electronAPI?.aiSttStatus?.()
    if (sttStatus && !sttStatus.hasGroqKey && !sttStatus.hasOpenRouterKey && !sttStatus.hasVoiceKey) {
      setShowKeyForm(true)
      setMessages((current) => [
        ...current,
        {
          role: 'note',
          text: 'Cloud speech needs a Groq or OpenRouter key (encrypted). Add one in API key, then try the mic again.'
        }
      ])
      return
    }

    voiceModeRef.current = true
    setIsVoiceActive(true)
    setVoicePhase('listening')
    setMessages((current) => [
      ...current,
      {
        role: 'note',
        text: 'Listening… click the mic again when done (Groq Whisper / OpenRouter STT).'
      }
    ])

    const handle = startVoiceDictation({
      lang: settings.voiceLanguage === 'Hindi' ? 'hi' : 'en',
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
        if (partial && partial !== 'Transcribing…') setPrompt(partial)
      },
      onFinal: (finalText) => {
        stopVoiceListen()
        setIsVoiceActive(false)
        setPrompt(finalText)
        handleSubmit(finalText)
      },
      onError: (message) => {
        stopVoiceListen()
        voiceModeRef.current = false
        setIsVoiceActive(false)
        setVoicePhase('idle')
        setMessages((current) => [...current, { role: 'note', text: message }])
      },
      onEnd: () => {
        voiceListenRef.current = null
        setIsVoiceActive(false)
        setVoicePhase((p) => (p === 'speaking' ? p : 'idle'))
      }
    })

    if ('error' in handle) {
      voiceModeRef.current = false
      setIsVoiceActive(false)
      setVoicePhase('idle')
      setMessages((current) => [...current, { role: 'note', text: handle.error }])
      return
    }
    voiceListenRef.current = handle
  }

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
      flashKeySaved('HeyGen Voice Turbo key saved (encrypted).')
    } else {
      setMessages((current) => [
        ...current,
        { role: 'note', text: result.error || 'Voice key save failed' }
      ])
    }
  }

  // Chronological chat: oldest at top, newest at bottom — pin viewport to latest.
  useEffect(() => {
    scrollChatToBottom()
  }, [messages, chatBusy])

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
              <div
                className={`ide-composer-wrap${messages.length > 0 || chatBusy ? ' ide-composer-wrap--chatting' : ''}`}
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
                      <strong>Add API key</strong>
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
                        {hasActiveKey && (
                          <button type="button" onClick={() => setShowKeyForm(false)}>
                            Close
                          </button>
                        )}
                      </div>
                      <hr className="ide-center-keyform__sep" />
                      <strong>Voice TTS — {voiceProviderLabel}</strong>
                      <p>
                        OpenRouter <code>sk-or-v1…</code> key for HeyGen Voice Turbo spoken replies.
                        Stored as encrypted <code>voice.key</code> (does not replace chat OpenRouter).
                        {hasVoiceKey ? ' Key on file ✓' : ' No voice key yet — chat OpenRouter can fall back.'}
                      </p>
                      <label className="ide-center-keyform__label" htmlFor="ide-home-voice-key">
                        Voice / HeyGen key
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
                  {messages.map((message, index) => (
                    <ChatPlainMessage
                      key={`m-${index}-${message.role}`}
                      role={message.role}
                      text={message.text}
                      className={`ide-center-msg ide-center-msg--${message.role}`}
                      data-chat-index={index}
                    />
                  ))}
                  {chatBusy && (
                    <ChatPlainMessage role="note" text="Thinking…" className="ide-center-msg ide-center-msg--note" />
                  )}
                  <div ref={messagesEndRef} data-chat-end="" />
                  </div>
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

                {/* Cursor-style wide pill composer */}
                <div className="ide-prompt-box">
                  <button type="button" className="ide-add-btn" title="Add Context" aria-label="Add">
                    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                      <path
                        d="M8 3V13M3 8H13"
                        stroke="currentColor"
                        strokeWidth="1.6"
                        strokeLinecap="round"
                      />
                    </svg>
                  </button>

                  <textarea
                    ref={promptInputRef}
                    className="ide-prompt-input"
                    placeholder="Plan, @ for context, / for commands"
                    value={prompt}
                    disabled={chatBusy}
                    onChange={(e) => {
                      setPrompt(e.target.value)
                      syncComposerTextareaHeight(e.target, 140)
                    }}
                    onKeyDown={handleKeyDown}
                    rows={1}
                  />

                  <div className="ide-prompt-actions__right" onClick={(e) => e.stopPropagation()}>
                      {/* Agents list: every named saved agent (cap 50); Save never removes siblings */}
                      <div className="ide-dropdown">
                        <button
                          type="button"
                          className="ide-model-btn"
                          title="Switch agent (backend picks the model)"
                          onClick={() => toggleDropdown('model')}
                        >
                          <span>{selectedAgentLabel}</span>
                          <svg width="10" height="10" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                            <path
                              d="M3 4.5L6 7.5L9 4.5"
                              stroke="currentColor"
                              strokeWidth="1.4"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                        </button>
                        {openDropdown === 'model' && (
                          <div
                            className="ide-dropdown__menu ide-dropdown__menu--right ide-dropdown__menu--agents"
                            role="listbox"
                            aria-label="Agents"
                            tabIndex={0}
                            onKeyDown={(event) => {
                              const root = event.currentTarget
                              const items = [
                                ...root.querySelectorAll<HTMLButtonElement>(
                                  'button:not([disabled])'
                                )
                              ]
                              if (!items.length) return
                              const idx = items.indexOf(document.activeElement as HTMLButtonElement)
                              if (event.key === 'ArrowDown') {
                                event.preventDefault()
                                const next = items[Math.min(items.length - 1, Math.max(0, idx) + 1)]
                                next?.focus()
                                next?.scrollIntoView({ block: 'nearest' })
                              } else if (event.key === 'ArrowUp') {
                                event.preventDefault()
                                const prev = items[Math.max(0, (idx < 0 ? 0 : idx) - 1)]
                                prev?.focus()
                                prev?.scrollIntoView({ block: 'nearest' })
                              } else if (event.key === 'Home') {
                                event.preventDefault()
                                root.scrollTop = 0
                                items[0]?.focus()
                                items[0]?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
                              } else if (event.key === 'End') {
                                event.preventDefault()
                                root.scrollTop = root.scrollHeight
                                items[items.length - 1]?.focus()
                                items[items.length - 1]?.scrollIntoView({
                                  block: 'nearest',
                                  inline: 'nearest'
                                })
                              }
                            }}
                          >
                            {agentChoices.length === 0 ? (
                              <button type="button" disabled>
                                <span className="ide-agent-choice__name">No agents yet</span>
                                <span className="ide-agent-choice__family">
                                  Save a name in Add API key
                                </span>
                              </button>
                            ) : (
                              agentChoices.map((agent) => (
                                <button
                                  key={agent.id}
                                  type="button"
                                  role="option"
                                  className={
                                    activeAgentId === agent.id ||
                                    (!activeAgentId &&
                                      provider === agent.provider &&
                                      selectedAgentLabel === agent.name)
                                      ? 'is-selected'
                                      : ''
                                  }
                                  onClick={() =>
                                    void pickAgent({
                                      id: agent.id,
                                      name: agent.name,
                                      provider: agent.provider
                                    })
                                  }
                                  data-agent-id={agent.id}
                                  data-agent-provider={agent.provider}
                                  data-agent-label={agent.name}
                                  data-agent-family={agent.family}
                                >
                                  <span className="ide-agent-choice__name">{agent.name}</span>
                                  <span className="ide-agent-choice__family">{agent.family}</span>
                                  {!agent.configured ? (
                                    <span className="ide-agent-choice__need"> · add key</span>
                                  ) : null}
                                </button>
                              ))
                            )}
                          </div>
                        )}
                      </div>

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

                      {/* White Voice / Submit Action Pill */}
                      <button
                        type="button"
                        className={`ide-voice-pill ${isVoiceActive ? 'is-listening' : ''}`}
                        title={prompt.trim() ? 'Send Prompt' : 'Start Voice Mode'}
                        onClick={() =>
                          prompt.trim() ? handleSubmit() : void toggleVoiceMode()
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
