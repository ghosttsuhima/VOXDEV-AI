import React, { useCallback, useEffect, useRef, useState } from 'react'
import './IdeWindowPage.css'
import { IdeMenuBar, type IdeUiToggles } from '../components/IdeMenuBar'
import { IdeTerminal } from '../components/IdeTerminal'
import { WorkbenchEmbed } from '../components/WorkbenchEmbed'
import { ProjectPreview } from '../components/ProjectPreview'
import { ProjectZipCard } from '../components/ProjectZipCard'
import { speechTextFromReply } from '../../../shared/speechText'
import { formatHostEditor, HostMonacoFallback } from '../components/HostMonacoFallback'
import { languageFromPath, starterContentFor } from '../../../shared/language'
import {
  buildRunCommand,
  detectLangFromContent,
  extractRunnableSnippet,
  langFromPath,
  parseScratchChoice,
  scratchNameFor,
  toScratchSource,
  unsupportedRunMessage,
  type RunLang
} from '../../../shared/runCommand'
import type { DirEntry } from '../types/electron'
import voxdevLogo from '../assets/voxdev-mark.png'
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
import { ChatPlainMessage } from '../components/ChatPlainMessage'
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
import { getSettings, setWindowZoom, updateSettings, type AppSettings } from '../lib/appearance'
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
import { SettingsPage, useSettingsNav } from '../components/settings/SettingsPage'
import {
  DiffPreview,
  QueueList,
  RotatingTips,
  SendButton,
  SourceControlView,
  StopButton,
  ToolApprovals,
  UsageSummaryBar
} from '../components/ChatExtras'
import { useChatQueue, type QueuedMessage } from '../hooks/useChatQueue'
import {
  AI_SETTINGS_EVENT,
  initialComposerMode,
  isSendKey,
  keyboardCaptured,
  matchShortcut,
  openDocs,
  rememberMode,
  reportAgentOutcome,
  shortcutFor,
  SHORTCUTS,
  splitVoiceSubmit
} from '../lib/appBehavior'
import { voiceLanguageCode, type ToolCallTrace } from '../../../shared/appPrefs'

interface IdeWindowPageProps {
  folderName: string
  folderPath: string
  settings: AppSettings
}

/** Menu entries that open a page of Settings. */
const SETTINGS_ACTIONS: Record<string, [string?, string?]> = {
  'pref:voxdev-settings': [],
  'pref:vscode-settings': ['editor'],
  'pref:shortcuts': ['shortcuts'],
  'pref:profiles': ['general', 'account'],
  'theme:color': ['appearance', 'theme'],
  'pref:online-services': ['browser'],
  'file:export-profile': ['beta', 'export'],
  'help:about': ['beta', 'version']
}

interface OpenFile {
  id: string
  name: string
  path?: string
  content: string
  dirty: boolean
  language: string
}

interface TermTab {
  key: string
  title: string
}

type SideView = 'explorer' | 'search' | 'scm' | 'run' | 'extensions'
type PanelTab = 'problems' | 'output' | 'debug' | 'terminal'

type AgentProposal = {
  id: string
  fileName: string
  filePath?: string
  originalContent: string
  proposedContent: string
  version?: number
  diffPreview: string
  fileId?: string
}

type AgentApproval = { id: string; path: string; summary: string }

type ProjectDownload = { folderName: string; folderPath: string; zipPath: string }
type ProjectPreviewInfo = { url: string; folderName: string; folderPath: string }

type AgentMessage =
  | {
      role: 'user' | 'assistant' | 'note'
      text: string
      workedMs?: number
      tools?: ToolCallTrace[]
      download?: ProjectDownload
      preview?: ProjectPreviewInfo
      code?: string
    }
  | { role: 'proposal'; text: string; proposal: AgentProposal }
  | { role: 'approval'; text: string; approval: AgentApproval; tools?: ToolCallTrace[] }

function isSecretFileName(fileName: string): boolean {
  return /^\.env|\.(pem|key)$/i.test(fileName)
}

const GEAR =
  'M12 9C10.3425 9 9.00002 10.3425 9.00002 12C9.00002 13.6575 10.3425 15 12 15C13.6575 15 15 13.6575 15 12C15 10.3425 13.6575 9 12 9ZM12 13.5C11.172 13.5 10.5 12.828 10.5 12C10.5 11.172 11.172 10.5 12 10.5C12.828 10.5 13.5 11.172 13.5 12C13.5 12.828 12.828 13.5 12 13.5ZM21.8475 14.5725L19.9185 12.942C19.8675 12.8985 19.8195 12.8505 19.776 12.7995C19.332 12.279 19.3965 11.5005 19.9185 11.058L21.8475 9.4275C22.0395 9.2655 22.113 9.0045 22.0365 8.766C21.579 7.3545 20.823 6.06 19.8285 4.962C19.7085 4.83 19.5405 4.758 19.368 4.758C19.2975 4.758 19.227 4.77 19.1595 4.794L16.779 5.6415C16.716 5.664 16.65 5.682 16.584 5.694C16.509 5.7075 16.434 5.715 16.3605 5.715C15.7725 5.715 15.2505 5.298 15.141 4.701L14.6865 2.223C14.6415 1.977 14.451 1.782 14.205 1.7295C13.485 1.5765 12.7485 1.5 12.0015 1.5C11.2545 1.5 10.5165 1.578 9.79652 1.7295C9.55052 1.782 9.36002 1.977 9.31502 2.223L8.86202 4.701C8.85002 4.767 8.83202 4.8315 8.80952 4.8945C8.62802 5.4 8.15102 5.715 7.64102 5.715C7.50302 5.715 7.36202 5.691 7.22402 5.643L4.84352 4.7955C4.77602 4.7715 4.70402 4.7595 4.63502 4.7595C4.46252 4.7595 4.29452 4.8315 4.17452 4.9635C3.17852 6.0615 2.42402 7.356 1.96502 8.7675C1.88702 9.006 1.96202 9.267 2.15402 9.429L4.08302 11.0595C4.13402 11.103 4.18202 11.151 4.22552 11.202C4.66952 11.7225 4.60502 12.501 4.08302 12.9435L2.15402 14.574C1.96202 14.736 1.88852 14.997 1.96502 15.2355C2.42252 16.647 3.17852 17.9415 4.17452 19.0395C4.29452 19.1715 4.46252 19.2435 4.63502 19.2435C4.70552 19.2435 4.77602 19.2315 4.84352 19.2075L7.22402 18.36C7.28702 18.3375 7.35302 18.3195 7.41902 18.3075C7.49402 18.294 7.56902 18.288 7.64252 18.288C8.23052 18.288 8.75252 18.705 8.86202 19.302L9.31502 21.78C9.36002 22.026 9.55052 22.221 9.79652 22.2735C10.5165 22.4265 11.2545 22.503 12.0015 22.503C12.7485 22.503 13.4865 22.425 14.205 22.2735C14.451 22.221 14.6415 22.026 14.6865 21.78L15.141 19.302C15.153 19.236 15.171 19.1715 15.1935 19.1085C15.375 18.603 15.852 18.288 16.362 18.288C16.5 18.288 16.641 18.312 16.779 18.36L19.158 19.2075C19.227 19.2315 19.2975 19.2435 19.3665 19.2435C19.539 19.2435 19.707 19.1715 19.827 19.0395C20.823 17.9415 21.5775 16.647 22.035 15.2355C22.113 14.997 22.038 14.736 21.846 14.574L21.8475 14.5725ZM19.092 17.589L17.2815 16.944C16.9845 16.839 16.6755 16.785 16.362 16.785C15.2085 16.785 14.1705 17.514 13.782 18.5985C13.731 18.738 13.6935 18.882 13.6665 19.029L13.3215 20.9055C12.8865 20.9685 12.444 21 12.0015 21C11.559 21 11.1165 20.9685 10.68 20.904L10.3365 19.0275C10.098 17.727 8.96552 16.7835 7.64252 16.7835C7.48052 16.7835 7.31552 16.7985 7.14902 16.8285C7.00352 16.8555 6.86102 16.893 6.72002 16.9425L4.90952 17.5875C4.35752 16.896 3.91652 16.1385 3.59102 15.321L5.05202 14.0865C5.61152 13.614 5.95202 12.951 6.01202 12.222C6.07202 11.493 5.84252 10.785 5.36702 10.227C5.27102 10.1145 5.16452 10.008 5.05202 9.912L3.59102 8.6775C3.91652 7.86 4.35752 7.101 4.90952 6.411L6.72002 7.056C7.01702 7.161 7.32602 7.215 7.64102 7.215C8.79452 7.215 9.83252 6.486 10.221 5.4015C10.272 5.2605 10.3095 5.1165 10.3365 4.971L10.68 3.0945C11.1165 3.0315 11.559 2.9985 12.0015 2.9985C12.444 2.9985 12.8865 3.03 13.3215 3.093L13.665 4.9695C13.9035 6.27 15.036 7.2135 16.359 7.2135C16.521 7.2135 16.686 7.1985 16.851 7.1685C16.9965 7.1415 17.1405 7.104 17.2815 7.0545L19.092 6.4095C19.644 7.0995 20.085 7.8585 20.4105 8.676L18.951 9.9105C18.3915 10.383 18.0495 11.046 17.991 11.775C17.931 12.504 18.1605 13.2135 18.636 13.77C18.7335 13.884 18.8385 13.989 18.9525 14.085L20.4135 15.3195C20.088 16.137 19.647 16.896 19.095 17.586L19.092 17.589Z'
const OPEN_EXTERNAL =
  'M15 9.5V12.5C15 13.879 13.879 15 12.5 15H3.5C2.121 15 1 13.879 1 12.5V3.5C1 2.121 2.121 1 3.5 1H6.5C6.776 1 7 1.224 7 1.5C7 1.776 6.776 2 6.5 2H3.5C2.673 2 2 2.673 2 3.5V12.5C2 13.327 2.673 14 3.5 14H12.5C13.327 14 14 13.327 14 12.5V9.5C14 9.224 14.224 9 14.5 9C14.776 9 15 9.224 15 9.5ZM14.5 1H9.5C9.224 1 9 1.224 9 1.5C9 1.776 9.224 2 9.5 2H13.293L9.147 6.146C8.952 6.341 8.952 6.658 9.147 6.853C9.245 6.951 9.373 6.999 9.501 6.999C9.629 6.999 9.757 6.95 9.855 6.853L14.001 2.707V6.5C14.001 6.776 14.225 7 14.501 7C14.777 7 15.001 6.776 15.001 6.5V1.5C15.001 1.224 14.777 1 14.501 1H14.5Z'

function LayoutIcon({
  kind,
  on
}: {
  kind: 'left' | 'bottom' | 'right'
  on: boolean
}): React.ReactElement {
  const frame =
    'M3.25 1.15h9.5a2.1 2.1 0 0 1 2.1 2.1v9.5a2.1 2.1 0 0 1-2.1 2.1h-9.5a2.1 2.1 0 0 1-2.1-2.1v-9.5a2.1 2.1 0 0 1 2.1-2.1z'
  const hollow =
    'M4.25 2.35h7.5a1 1 0 0 1 1 1v9.3a1 1 0 0 1-1 1h-7.5a1 1 0 0 1-1-1v-9.3a1 1 0 0 1 1-1z'
  const holes = {
    left: 'M6.2 2.35h5.55a1 1 0 0 1 1 1v9.3a1 1 0 0 1-1 1H6.2V2.35z',
    bottom: 'M4.25 2.35h7.5a1 1 0 0 1 1 1V9.65H3.25V3.35a1 1 0 0 1 1-1z',
    right: 'M4.25 2.35H9.75v11.3H4.25a1 1 0 0 1-1-1v-9.3a1 1 0 0 1 1-1z'
  }
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path fillRule="evenodd" d={`${frame}${on ? holes[kind] : hollow}`} />
      {!on && kind === 'left' && <path d="M5.95 1.15h1.15V14.85H5.95z" />}
      {!on && kind === 'bottom' && <path d="M1.15 9.45h13.7v1.15H1.15z" />}
      {!on && kind === 'right' && <path d="M8.9 1.15h1.15V14.85H8.9z" />}
    </svg>
  )
}


function joinPath(root: string, name: string): string {
  const left = root.replace(/[/\\]+$/, '')
  const right = name.replace(/^[/\\]+/, '').replace(/\\/g, '/')
  const sep = left.includes('/') && !left.includes('\\') ? '/' : '\\'
  return `${left}${sep}${right.split('/').join(sep)}`
}

function parentDirOf(filePath: string): string {
  const normalized = filePath.replace(/[/\\]+$/, '')
  const idx = Math.max(normalized.lastIndexOf('\\'), normalized.lastIndexOf('/'))
  return idx >= 0 ? normalized.slice(0, idx) : normalized
}

function isSafeEntryName(name: string): boolean {
  const trimmed = name.trim()
  if (!trimmed || trimmed === '.' || trimmed === '..') return false
  // eslint-disable-next-line no-control-regex
  if (/[<>:"|?*\u0000-\u001f]/.test(trimmed)) return false
  if (trimmed.includes('/') || trimmed.includes('\\')) return false
  return true
}

function ExplorerNode({
  entry,
  depth,
  activePath,
  expanded,
  childrenByPath,
  onToggle,
  onOpenFile
}: {
  entry: DirEntry
  depth: number
  activePath?: string
  expanded: Set<string>
  childrenByPath: Record<string, DirEntry[]>
  onToggle: (path: string) => void
  onOpenFile: (entry: DirEntry) => void
}): React.ReactElement {
  const isOpen = expanded.has(entry.path)
  const kids = childrenByPath[entry.path] ?? []

  return (
    <>
      <button
        type="button"
        className={`iwp-tree-row ${!entry.isDirectory && entry.path === activePath ? 'is-selected' : ''}`}
        style={{ paddingLeft: 8 + depth * 12 }}
        onClick={() => {
          if (entry.isDirectory) onToggle(entry.path)
          else onOpenFile(entry)
        }}
        title={entry.path}
      >
        {entry.isDirectory ? (isOpen ? '▾ ' : '▸ ') : ''}
        {entry.name}
      </button>
      {entry.isDirectory &&
        isOpen &&
        kids.map((child) => (
          <ExplorerNode
            key={child.path}
            entry={child}
            depth={depth + 1}
            activePath={activePath}
            expanded={expanded}
            childrenByPath={childrenByPath}
            onToggle={onToggle}
            onOpenFile={onOpenFile}
          />
        ))}
    </>
  )
}

export const IdeWindowPage: React.FC<IdeWindowPageProps> = ({
  folderName,
  folderPath,
  settings
}) => {
  const [workspaceName, setWorkspaceName] = useState(folderName || 'Folder')
  const [workspacePath, setWorkspacePath] = useState(folderPath || '')
  const displayName = workspaceName || 'Folder'
  const [folderOpen, setFolderOpen] = useState(Boolean(folderPath || folderName))
  const [files, setFiles] = useState<OpenFile[]>([])
  const [openIds, setOpenIds] = useState<string[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [sideView, setSideView] = useState<SideView>('explorer')
  const [search, setSearch] = useState('')
  const [panelTab, setPanelTab] = useState<PanelTab>('terminal')
  const [editorSplit, setEditorSplit] = useState<'single' | 'right' | 'down'>('single')
  type AgentProvider = 'groq' | 'google' | 'openrouter' | 'nvidia'
  type AgentLabelMap = { groq: string; google: string; openrouter: string; nvidia: string }
  type SavedAgentRow = { id: string; name: string; provider: AgentProvider; model?: string }
  const DEFAULT_AGENT_LABELS: AgentLabelMap = {
    groq: 'Groq',
    google: 'Google',
    openrouter: 'OpenRouter',
    nvidia: 'NVIDIA'
  }
  const PROVIDER_FAMILY = DEFAULT_AGENT_LABELS
  const toUiProvider = (p: string | undefined | null): AgentProvider =>
    p === 'google' ? 'google' : p === 'openrouter' ? 'openrouter' : p === 'nvidia' ? 'nvidia' : 'groq'
  const [provider, setProvider] = useState<AgentProvider>('groq')
  const [agentLabels, setAgentLabels] = useState<AgentLabelMap>(DEFAULT_AGENT_LABELS)
  const [savedAgents, setSavedAgents] = useState<SavedAgentRow[]>([])
  const [activeAgentId, setActiveAgentId] = useState<string | null>(null)
  const agentName = (p: AgentProvider, labels: AgentLabelMap = agentLabels): string =>
    labels[p] || DEFAULT_AGENT_LABELS[p]
  const applyAgentLabels = (labels?: Partial<AgentLabelMap> | null): AgentLabelMap => {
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
  const [model, setModel] = useState('Groq')
  const [agentDraft, setAgentDraft] = useState('')
  const draftTextRef = useRef('')
  draftTextRef.current = agentDraft
  const [plusOpen, setPlusOpen] = useState(false)
  const [composerMode, setComposerMode] = useState<ComposerMode | null>(initialComposerMode)
  const chooseMode = (mode: ComposerMode | null): void => {
    rememberMode(mode)
    setComposerMode(mode)
  }
  const [composerFiles, setComposerFiles] = useState<ComposerFile[]>([])
  const [composerMcps, setComposerMcps] = useState<ComposerMcp[]>([])
  const [messages, setMessages] = useState<AgentMessage[]>([])
  const [agentBusy, setAgentBusy] = useState(false)
  const [hasGroqKey, setHasGroqKey] = useState(false)
  const [hasGoogleKey, setHasGoogleKey] = useState(false)
  const [hasOpenRouterKey, setHasOpenRouterKey] = useState(false)
  const [hasNvidiaKey, setHasNvidiaKey] = useState(false)
  const [teamApi, setTeamApi] = useState(false)
  const [teamAgents, setTeamAgents] = useState<TeamPickerAgent[]>([])
  const [hasVoiceKey, setHasVoiceKey] = useState(false)
  const [voiceKeyDraft, setVoiceKeyDraft] = useState('')
  const [hasSerperKey, setHasSerperKey] = useState(false)
  const [serperKeyDraft, setSerperKeyDraft] = useState('')
  const [voiceId, setVoiceId] = useState('Ms9OTvWb99V6DwRHZn6q')
  const [voiceProviderLabel, setVoiceProviderLabel] = useState(
    'ElevenLabs'
  )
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
    setAgentDraft(voiceCaption)
  }, [voiceCaption])
  const [showKeyForm, setShowKeyForm] = useState(false)
  const [keyFormProvider, setKeyFormProvider] = useState<AgentProvider>('groq')
  const [keyDraft, setKeyDraft] = useState('')
  const [labelDraft, setLabelDraft] = useState(DEFAULT_AGENT_LABELS.groq)
  const agentBusyRef = useRef(false)
  const keyInputRef = useRef<HTMLInputElement | null>(null)
  const agentChatScrollRef = useRef<HTMLDivElement | null>(null)
  const agentMessagesEndRef = useRef<HTMLDivElement | null>(null)
  const agentDraftRef = useRef<HTMLTextAreaElement | null>(null)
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

  const scrollAgentChatToBottom = (): void => {
    const root = agentChatScrollRef.current
    const end = agentMessagesEndRef.current
    const pin = (): void => {
      if (root) root.scrollTop = root.scrollHeight
      end?.scrollIntoView({ block: 'end', behavior: 'auto' })
    }
    requestAnimationFrame(() => {
      pin()
      requestAnimationFrame(pin)
    })
  }

  // Chronological chat: oldest at top, newest at bottom — pin viewport to latest.
  useEffect(() => {
    scrollAgentChatToBottom()
  }, [messages, agentBusy])

  useEffect(() => {
    syncComposerTextareaHeight(agentDraftRef.current, 120)
  }, [agentDraft])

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
  const [termTabs, setTermTabs] = useState<TermTab[]>([{ key: 'term-1', title: 'powershell' }])
  const [activeTermKey, setActiveTermKey] = useState('term-1')
  const [pendingRun, setPendingRun] = useState<{
    id: number
    command: string
    termKey: string
  } | null>(null)
  const cursor = { line: 1, col: 1 }
  const [zoom, setZoom] = useState(100)
  const [toast, setToast] = useState<string | null>(null)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const settingsNav = useSettingsNav()
  const [settingsInBack, setSettingsInBack] = useState(false)
  const settingsVisible = settingsNav.open && !settingsInBack
  useEffect(() => {
    setSettingsInBack(false)
    setSettingsOpen(false)
    setPaletteOpen(false)
  }, [settingsNav.target])
  const [approvalsSlot, setApprovalsSlot] = useState<HTMLDivElement | null>(null)
  const showEditorTab = useCallback(() => setSettingsInBack(true), [])
  // The editor behind an open Settings tab must not take keyboard input.
  useEffect(() => {
    if (!settingsVisible) return
    const guard = (event: FocusEvent): void => {
      const target = event.target as HTMLElement | null
      if (!target?.closest?.('.iwp-editor-stage') || target.closest('.iwp-settings-host')) return
      document.querySelector<HTMLElement>('.iwp-settings-host .vs-root')?.focus({ preventScroll: true })
    }
    document.addEventListener('focus', guard, true)
    return () => document.removeEventListener('focus', guard, true)
  }, [settingsVisible])
  useEffect(() => {
    setWindowZoom(zoom)
  }, [zoom])
  const [rootEntries, setRootEntries] = useState<DirEntry[]>([])
  const [childrenByPath, setChildrenByPath] = useState<Record<string, DirEntry[]>>({})
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [explorerError, setExplorerError] = useState<string | null>(null)
  const [workspaceReady, setWorkspaceReady] = useState(false)
  const [explorerLoaded, setExplorerLoaded] = useState(false)
  const [autoOpened, setAutoOpened] = useState(false)
  const [workbenchError, setWorkbenchError] = useState<string | null>(null)
  const [workbenchKey, setWorkbenchKey] = useState(0)
  const [engineOpenSeq, setEngineOpenSeq] = useState(0)
  const [engineContentReady, setEngineContentReady] = useState(false)
  const [explorerFocusPath, setExplorerFocusPath] = useState<string | null>(null)
  const [createMode, setCreateMode] = useState<'file' | 'folder' | null>(null)
  const [createDraft, setCreateDraft] = useState('')
  const createBusyRef = useRef(false)
  const [panels, setToggles] = useState({
    primarySidebar: true,
    secondarySidebar: true,
    bottomPanel: true
  })
  const toggles: IdeUiToggles = {
    ...panels,
    autoSave: settings.editorAutoSave,
    wordWrap: settings.editorWordWrap,
    statusBar: settings.statusBar
  }

  useEffect(() => {
    let cancelled = false
    const loadAiSettings = async (): Promise<void> => {
      if (!window.electronAPI?.aiSettingsGet) return
      try {
        const snap = await window.electronAPI.aiSettingsGet()
        if (cancelled) return
        const uiProvider = toUiProvider(snap.provider)
        const labels = applyAgentLabels(snap.agentLabels)
        const list = applySavedAgents(snap.agents, snap.activeAgentId ?? null)
        setProvider(uiProvider)
        setHasGroqKey(snap.hasGroqKey)
        setHasGoogleKey(snap.hasGoogleKey)
        setHasOpenRouterKey(!!snap.hasOpenRouterKey)
        setHasNvidiaKey(!!snap.hasNvidiaKey)
        setTeamApi(!!snap.teamApi)
        if (Array.isArray(snap.teamAgents)) setTeamAgents(snap.teamAgents)
        setHasVoiceKey(!!snap.hasVoiceKey)
        setHasSerperKey(!!snap.hasSerperKey)
        if (snap.voiceProviderLabel) setVoiceProviderLabel(snap.voiceProviderLabel)
        if (snap.voice?.voiceId) setVoiceId(snap.voice.voiceId)
        const activeHasKey =
          uiProvider === 'groq'
            ? snap.hasGroqKey
            : uiProvider === 'google'
              ? snap.hasGoogleKey
              : uiProvider === 'nvidia'
                ? !!snap.hasNvidiaKey
                : !!snap.hasOpenRouterKey
        setShowKeyForm(!snap.teamApi && !activeHasKey)
        setKeyFormProvider(uiProvider)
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
        if (!active) setActiveAgentId(null)
        const display = active?.name || (visible.length ? agentName(uiProvider, labels) : 'Auto')
        setModel(display)
        setLabelDraft(display)
      } catch {
        /* ignore */
      }
    }
    void loadAiSettings()
    const reload = (): void => void loadAiSettings()
    window.addEventListener(AI_SETTINGS_EVENT, reload)
    return () => {
      cancelled = true
      window.removeEventListener(AI_SETTINGS_EVENT, reload)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    const resolveWorkspace = async (): Promise<void> => {
      const api = window.electronAPI
      if (!api?.ensureWorkspace) {
        const fallback = folderPath || 'C:\\Projects\\VOXDEV-AI'
        if (!cancelled) {
          setWorkspacePath(fallback)
          setWorkspaceName(folderName || 'VOXDEV-AI')
          setFolderOpen(true)
          setWorkspaceReady(true)
        }
        return
      }
      try {
        const resolved = await api.ensureWorkspace({
          folderName: folderName || undefined,
          folderPath: folderPath || undefined
        })
        if (cancelled) return
        setWorkspacePath(resolved.folderPath)
        setWorkspaceName(resolved.folderName)
        setFolderOpen(true)
        setWorkspaceReady(true)
        if (resolved.created) {
          setToast(`Created workspace ${resolved.folderName}`)
        } else if (resolved.fallback && getSettings().warningNotifications) {
          setToast(`Opened ${resolved.folderName} (requested folder was missing)`)
        }
      } catch (error) {
        if (cancelled) return
        setExplorerError(error instanceof Error ? error.message : 'Failed to open workspace')
        setWorkspacePath(folderPath || 'C:\\Projects\\VOXDEV-AI')
        setWorkspaceReady(true)
      }
    }
    void resolveWorkspace()
    return () => {
      cancelled = true
    }
  }, [folderName, folderPath])

  const activeFile = files.find((file) => file.id === activeId) ?? null
  const visibleFiles = files.filter((file) =>
    file.name.toLowerCase().includes(search.trim().toLowerCase())
  )

  const showToast = (message: string): void => {
    setToast(message)
  }

  const refreshRoot = useCallback(async (): Promise<void> => {
    if (!workspacePath || !window.electronAPI?.listDir) {
      setRootEntries([])
      setExplorerError(
        window.electronAPI?.listDir
          ? 'No folder path provided.'
          : 'File explorer needs the Electron app.'
      )
      setExplorerLoaded(true)
      return
    }
    try {
      const exists = window.electronAPI.pathExists
        ? await window.electronAPI.pathExists(workspacePath)
        : true
      if (!exists) {
        setRootEntries([])
        setExplorerError(`Folder not found: ${workspacePath}`)
        return
      }
      const entries = await window.electronAPI.listDir(workspacePath)
      setRootEntries(entries)
      setExplorerError(null)
      setExplorerLoaded(true)
    } catch (error) {
      setRootEntries([])
      setExplorerError(error instanceof Error ? error.message : 'Failed to list folder')
      setExplorerLoaded(true)
    }
  }, [workspacePath])

  useEffect(() => {
    if (folderOpen && workspaceReady) void refreshRoot()
  }, [folderOpen, workspaceReady, refreshRoot])

  const toggleDir = async (dirPath: string): Promise<void> => {
    setExplorerFocusPath(dirPath)
    setExpanded((current) => {
      const next = new Set(current)
      if (next.has(dirPath)) next.delete(dirPath)
      else next.add(dirPath)
      return next
    })
    if (!childrenByPath[dirPath] && window.electronAPI?.listDir) {
      try {
        const entries = await window.electronAPI.listDir(dirPath)
        setChildrenByPath((current) => ({ ...current, [dirPath]: entries }))
      } catch (error) {
        showToast(error instanceof Error ? error.message : 'Failed to expand folder')
      }
    }
  }

  const createTargetDir = useCallback((): string => {
    if (explorerFocusPath && expanded.has(explorerFocusPath)) return explorerFocusPath
    if (explorerFocusPath) {
      // Focused a folder that may be collapsed, or a file path under the tree.
      const focusedIsDir =
        rootEntries.some((e) => e.path === explorerFocusPath && e.isDirectory) ||
        Object.values(childrenByPath).some((list) =>
          list.some((e) => e.path === explorerFocusPath && e.isDirectory)
        )
      if (focusedIsDir) return explorerFocusPath
      return parentDirOf(explorerFocusPath)
    }
    if (activeFile?.path) return parentDirOf(activeFile.path)
    return workspacePath
  }, [explorerFocusPath, expanded, rootEntries, childrenByPath, activeFile?.path, workspacePath])

  const refreshExplorer = useCallback(async (): Promise<void> => {
    setChildrenByPath({})
    await refreshRoot()
    // Re-list currently expanded folders so the tree stays populated.
    const listDir = window.electronAPI?.listDir
    if (!listDir) return
    const dirs = Array.from(expanded)
    if (dirs.length === 0) return
    const next: Record<string, DirEntry[]> = {}
    await Promise.all(
      dirs.map(async (dir) => {
        try {
          next[dir] = await listDir(dir)
        } catch {
          /* skip */
        }
      })
    )
    setChildrenByPath(next)
  }, [refreshRoot, expanded])

  const collapseExplorer = useCallback((): void => {
    setExpanded(new Set())
  }, [])

  const beginExplorerCreate = useCallback(
    (mode: 'file' | 'folder'): void => {
      if (!workspacePath) {
        showToast('Open a folder first.')
        return
      }
      setSideView('explorer')
      setToggles((current) => ({ ...current, primarySidebar: true }))
      setCreateMode(mode)
      setCreateDraft(mode === 'file' ? 'untitled.js' : 'New Folder')
      setPaletteOpen(false)
    },
    [workspacePath]
  )

  const cancelExplorerCreate = useCallback((): void => {
    setCreateMode(null)
    setCreateDraft('')
  }, [])

  const openFileInEditor = (file: OpenFile): void => {
    showEditorTab()
    setOpenIds((ids) => (ids.includes(file.id) ? ids : [...ids, file.id]))
    setActiveId(file.id)
    // Always nudge the engine — same-path clicks must still switch the guest editor.
    setEngineOpenSeq((seq) => seq + 1)
  }

  const openDiskFile = useCallback(async (entry: DirEntry, background = false): Promise<void> => {
    if (!background) showEditorTab()
    setExplorerFocusPath(entry.path)
    // Open the engine tab immediately — do not wait on disk I/O (keeps workbench warm/fast).
    const stub: OpenFile = {
      id: entry.path,
      name: entry.name,
      path: entry.path,
      content: '',
      dirty: false,
      language: languageFromPath(entry.path)
    }
    setFiles((current) => {
      if (current.some((item) => item.path === stub.path)) return current
      return [...current, stub]
    })
    setOpenIds((ids) => (ids.includes(stub.id) ? ids : [...ids, stub.id]))
    setActiveId(stub.id)
    setEngineOpenSeq((seq) => seq + 1)
    // Show host Monaco until the Full engine paints this file.
    setEngineContentReady(false)

    if (!window.electronAPI?.readFile) return
    try {
      const content = await window.electronAPI.readFile(entry.path)
      setFiles((current) =>
        current.map((item) =>
          item.path === entry.path
            ? { ...item, content, dirty: false, language: languageFromPath(entry.path) }
            : item
        )
      )
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Failed to open file')
    }
  }, [])

  const confirmExplorerCreate = useCallback(async (): Promise<void> => {
    if (!createMode || !workspacePath || createBusyRef.current) return
    const name = createDraft.trim()
    if (!isSafeEntryName(name)) {
      showToast('Enter a valid file or folder name.')
      return
    }
    const parent = createTargetDir() || workspacePath
    const targetPath = joinPath(parent, name)
    const api = window.electronAPI
    if (!api) {
      showToast('Creating files requires the Electron app.')
      return
    }

    createBusyRef.current = true
    try {
      if (createMode === 'folder') {
        if (!api.mkdir) {
          showToast('Creating folders requires the Electron app.')
          return
        }
        if (api.pathExists && (await api.pathExists(targetPath))) {
          showToast(`Already exists: ${name}`)
          return
        }
        await api.mkdir({ path: targetPath })
        setExpanded((current) => new Set(current).add(parent))
        setExplorerFocusPath(targetPath)
        setCreateMode(null)
        setCreateDraft('')
        await refreshExplorer()
        showToast(`Created folder ${name}`)
        return
      }

      // New File — language comes from the extension (.js .ts .py .java .xml .pom …).
      const content = starterContentFor(name)
      let createdNew = true
      if (api.createFile) {
        const result = await api.createFile({ path: targetPath, content })
        createdNew = !!result.created
      } else if (api.writeFile) {
        if (api.pathExists && (await api.pathExists(targetPath))) {
          createdNew = false
        } else {
          await api.writeFile({ path: targetPath, content })
        }
      } else {
        showToast('Creating files requires the Electron app.')
        return
      }

      setExpanded((current) => new Set(current).add(parent))
      setCreateMode(null)
      setCreateDraft('')
      await refreshExplorer()
      // Give the Full engine file watcher a moment before the first open attempt.
      await new Promise((resolve) => window.setTimeout(resolve, createdNew ? 350 : 0))
      await openDiskFile({
        name,
        path: targetPath,
        isDirectory: false
      })
      // Retry opens — brand-new paths can miss the first Quick Open / explorer click.
      window.setTimeout(() => setEngineOpenSeq((seq) => seq + 1), 500)
      window.setTimeout(() => setEngineOpenSeq((seq) => seq + 1), 1100)
      showToast(createdNew ? `Created ${name}` : `Opened ${name}`)
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Failed to create')
    } finally {
      createBusyRef.current = false
    }
  }, [createMode, createDraft, workspacePath, createTargetDir, refreshExplorer, openDiskFile])

  // Prefetch a buffer so Run (F5) has an active file; editing happens in the full engine.
  // Mark autoOpened only after the first file is selected so WorkbenchEmbed can boot with openFilePath.
  useEffect(() => {
    if (!workspaceReady || !explorerLoaded || autoOpened) return
    if (openIds.length > 0) {
      setAutoOpened(true)
      return
    }
    // Prefer light files first — opening .java on cold boot can stall the editor
    // while Red Hat Java / JDK download runs (blank black center).
    const preferred =
      rootEntries.find((e) => !e.isDirectory && /^index\.(js|ts|tsx|jsx)$/i.test(e.name)) ||
      rootEntries.find((e) => !e.isDirectory && /^readme(\.|$)/i.test(e.name)) ||
      rootEntries.find((e) => !e.isDirectory && /\.(md|txt|js|ts|tsx|jsx|json)$/i.test(e.name) && !/^prove_/i.test(e.name)) ||
      rootEntries.find((e) => !e.isDirectory && /^main\.java$/i.test(e.name)) ||
      rootEntries.find(
        (e) =>
          !e.isDirectory &&
          !/^prove_/i.test(e.name) &&
          /\.(py|cs|go|rs|java)$/i.test(e.name)
      ) ||
      rootEntries.find((e) => !e.isDirectory && !/^prove_/i.test(e.name))
    if (preferred) {
      void openDiskFile(preferred, true).finally(() => setAutoOpened(true))
      return
    }
    const fileId = `untitled-${Date.now()}`
    const file: OpenFile = {
      id: fileId,
      name: 'Untitled-1',
      content: '// Start coding in VOXDEV\n',
      dirty: true,
      language: 'javascript'
    }
    setFiles([file])
    setOpenIds([fileId])
    setActiveId(fileId)
    setAutoOpened(true)
  }, [workspaceReady, explorerLoaded, autoOpened, openIds.length, rootEntries, openDiskFile])

  const createFile = useCallback((): void => {
    if (workspacePath && folderOpen) {
      beginExplorerCreate('file')
      return
    }
    showEditorTab()
    const fileId = `untitled-${Date.now()}`
    setFiles((current) => {
      const next = current.filter((file) => file.name.startsWith('Untitled')).length + 1
      const file: OpenFile = {
        id: fileId,
        name: `Untitled-${next}`,
        content: '',
        dirty: true,
        language: 'plaintext'
      }
      return [...current, file]
    })
    setOpenIds((ids) => (ids.includes(fileId) ? ids : [...ids, fileId]))
    setActiveId(fileId)
    setSideView('explorer')
    setToggles((current) => ({ ...current, primarySidebar: true }))
    setPaletteOpen(false)
  }, [workspacePath, folderOpen, beginExplorerCreate])

  const toggleTerminal = useCallback((): void => {
    setToggles((current) => {
      const closing = current.bottomPanel && panelTab === 'terminal'
      return { ...current, bottomPanel: !closing }
    })
    setPanelTab('terminal')
    setPaletteOpen(false)
  }, [panelTab])

  const openCommandPalette = useCallback((): void => {
    setPaletteOpen(true)
    setSettingsOpen(false)
  }, [])

  const closeFile = (id: string): void => {
    const next = openIds.filter((openId) => openId !== id)
    setOpenIds(next)
    setActiveId((current) => (current === id ? (next[next.length - 1] ?? null) : current))
  }

  const openPath = (path: string): void => {
    const normalized = workspacePath.includes('\\') ? path.replace(/\//g, '\\') : path
    void openDiskFile({
      name: normalized.split(/[/\\]/).pop() || normalized,
      path: normalized,
      isDirectory: false
    })
  }

  const saveFile = async (opened: OpenFile | null = activeFile): Promise<void> => {
    let file = opened
    if (!file) {
      showToast('Nothing to save')
      return
    }
    const api = window.electronAPI
    if (!api?.writeFile && !api?.saveAs) {
      showToast('Saving requires the Electron app.')
      return
    }
    if (getSettings().editorFormatOnSave && file.id === activeId) {
      const formatted = await formatHostEditor()
      if (formatted !== null && formatted !== file.content) {
        const id = file.id
        file = { ...file, content: formatted }
        setFiles((current) =>
          current.map((item) => (item.id === id ? { ...item, content: formatted } : item))
        )
      }
    }
    const target = file
    try {
      if (file.path && api.writeFile) {
        await api.writeFile({ path: file.path, content: file.content })
        setFiles((current) =>
          current.map((item) => (item.id === target.id ? { ...item, dirty: false } : item))
        )
        showToast(`Saved ${file.name}`)
        return
      }
      const saved = await api.saveAs?.({
        defaultPath: workspacePath ? `${workspacePath}\\${file.name}` : file.name,
        content: file.content,
        workspaceRoot: workspacePath || undefined
      })
      if (!saved) {
        showToast('Save cancelled')
        return
      }
      setFiles((current) =>
        current.map((item) =>
          item.id === target.id
            ? {
                ...item,
                id: saved.path,
                name: saved.name,
                path: saved.path,
                dirty: false,
                language: languageFromPath(saved.path)
              }
            : item
        )
      )
      setOpenIds((ids) => ids.map((id) => (id === target.id ? saved.path : id)))
      setActiveId(saved.path)
      showToast(`Saved ${saved.name}`)
      void refreshRoot()
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Save failed')
    }
  }

  const addTerminal = (): void => {
    const key = `term-${Date.now()}`
    setTermTabs((current) => [...current, { key, title: `powershell ${current.length + 1}` }])
    setActiveTermKey(key)
    setPanelTab('terminal')
    setToggles((current) => ({ ...current, bottomPanel: true }))
    // Do not leave a stale Run targeting the previous tab.
    setPendingRun(null)
  }

  const queueTerminalCommand = useCallback(
    (command: string): void => {
      // Always target the selected terminal tab — never fall back to the first session.
      const termKey = activeTermKey
      setPanelTab('terminal')
      setToggles((current) => ({ ...current, bottomPanel: true }))
      setActiveTermKey(termKey)
      setPendingRun({ id: Date.now(), command, termKey })
    },
    [activeTermKey]
  )

  const writeScratchAndOpen = useCallback(
    async (lang: RunLang, source: string): Promise<OpenFile | null> => {
      const name = scratchNameFor(lang)
      const targetPath = workspacePath ? `${workspacePath}\\${name}` : name
      const api = window.electronAPI
      if (!api?.writeFile) {
        showToast('Saving scratch file requires the Electron app.')
        return null
      }
      try {
        await api.writeFile({ path: targetPath, content: source })
        const file: OpenFile = {
          id: targetPath,
          name,
          path: targetPath,
          content: source,
          dirty: false,
          language: languageFromPath(targetPath)
        }
        setFiles((current) => [...current.filter((item) => item.path !== targetPath), file])
        setOpenIds((ids) => (ids.includes(file.id) ? ids : [...ids, file.id]))
        setActiveId(file.id)
        void refreshRoot()
        return file
      } catch (error) {
        showToast(error instanceof Error ? error.message : 'Failed to create scratch file')
        return null
      }
    },
    [workspacePath, refreshRoot]
  )

  const runActiveFile = useCallback(async (): Promise<void> => {
    const file = files.find((item) => item.id === activeId) ?? null
    if (!file) {
      showToast('Nothing to run — open a file first')
      return
    }

    let runFile = file
    const pathLang: RunLang = file.path ? langFromPath(file.path) : 'unsupported'
    const snippet = extractRunnableSnippet(file.content || '')
    let runLang: RunLang = pathLang

    if (pathLang === 'unsupported') {
      const detected = detectLangFromContent(snippet)
      if (!detected) {
        showToast(unsupportedRunMessage(file.path || file.name))
        return
      }
      const defaultChoice =
        detected === 'python' ? 'py' : detected === 'typescript' ? 'ts' : detected === 'java' ? 'java' : 'js'
      const answer = window.prompt(
        `${file.name} isn't a runnable source file.\n\nCreate a scratch and run it.\nEnter: js / ts / py / java\n\nDetected: ${detected}`,
        defaultChoice
      )
      if (answer === null) return
      const chosen = parseScratchChoice(answer, detected)
      if (!chosen || chosen === 'unsupported') {
        showToast('Enter js, ts, py, or java to create a scratch file.')
        return
      }
      const source = toScratchSource(chosen, snippet)
      const created = await writeScratchAndOpen(chosen, source)
      if (!created) return
      runFile = created
      runLang = chosen
    }

    // Save dirty disk files before run.
    if (runFile.path && runFile.dirty) {
      await saveFile(runFile)
    } else if (!runFile.path) {
      // Untitled buffer: persist a language scratch then run.
      const nextLang: RunLang =
        runLang !== 'unsupported' ? runLang : detectLangFromContent(snippet) ?? 'unsupported'
      if (nextLang === 'unsupported') {
        showToast('Save the file as .js / .ts / .py / .java before running.')
        return
      }
      const source = toScratchSource(nextLang, snippet)
      const created = await writeScratchAndOpen(nextLang, source)
      if (!created) return
      runFile = created
      runLang = nextLang
    }

    if (!runFile.path) {
      showToast('Save the file before running.')
      return
    }

    if (runLang === 'unsupported') {
      showToast(unsupportedRunMessage(runFile.path))
      return
    }

    const plan = buildRunCommand(runFile.path, runLang)
    if (!plan) {
      showToast(unsupportedRunMessage(runFile.path))
      return
    }

    // XML validates; never pretend non-programs are executing.
    if (plan.mode === 'validate') {
      showToast(`Validating ${runFile.name} (XML well-formedness — not executing)…`)
    } else if (plan.mode === 'guide') {
      showToast(`${plan.label}: checking toolchain for ${runFile.name}…`)
    } else {
      showToast(`Running ${runFile.name} (${plan.label})…`)
    }
    queueTerminalCommand(plan.command)
  }, [files, activeId, writeScratchAndOpen, queueTerminalCommand, saveFile])

  const closeTerminal = (key: string): void => {
    setTermTabs((current) => {
      if (current.length <= 1) return current
      const next = current.filter((tab) => tab.key !== key)
      setActiveTermKey((active) => (active === key ? next[next.length - 1].key : active))
      return next
    })
  }

  const selectAgentProvider = async (
    next: AgentProvider,
    opts?: { agentId?: string; agentName?: string }
  ): Promise<void> => {
    setProvider(next)
    setKeyFormProvider(next)
    if (opts?.agentId) setActiveAgentId(opts.agentId)
    const display = opts?.agentName || agentName(next)
    setModel(display)
    setLabelDraft(display)
    setShowKeyForm(!teamApi && !hasKeyFor(next))
    if (window.electronAPI?.aiSettingsSetProvider) {
      const snap = await window.electronAPI.aiSettingsSetProvider({
        provider: next,
        agentId: opts?.agentId
      })
      setHasGroqKey(snap.hasGroqKey)
      setHasGoogleKey(snap.hasGoogleKey)
      setHasOpenRouterKey(!!snap.hasOpenRouterKey)
      setHasNvidiaKey(!!snap.hasNvidiaKey)
      setTeamApi(!!snap.teamApi)
      if (Array.isArray(snap.teamAgents)) setTeamAgents(snap.teamAgents)
      const labels = applyAgentLabels(snap.agentLabels)
      const list = applySavedAgents(snap.agents, snap.activeAgentId ?? null)
      const active =
        (opts?.agentId && list.find((a) => a.id === opts.agentId)) ||
        (snap.activeAgentId && list.find((a) => a.id === snap.activeAgentId)) ||
        list.find((a) => a.provider === next) ||
        null
      const nextDisplay = active?.name || opts?.agentName || agentName(next, labels)
      setModel(nextDisplay)
      setLabelDraft(nextDisplay)
    }
    void window.electronAPI?.aiSettingsSetModel?.({ model: 'Auto' })
  }

  const selectAuto = (): void => {
    setActiveAgentId(null)
    setModel('Auto')
    setLabelDraft('Auto')
    setShowKeyForm(false)
    void window.electronAPI?.aiSettingsSetModel?.({ model: 'Auto' })
  }

  useEffect(() => {
    if (activeAgentId && settings.disabledAgents.includes(activeAgentId)) selectAuto()
  }, [activeAgentId, settings.disabledAgents])

  const saveProviderKey = async (): Promise<void> => {
    const input = keyInputRef.current ?? (document.getElementById('iwp-api-key') as HTMLInputElement | null)
    const key = (input?.value || keyDraft).trim()
    if (!window.electronAPI?.aiSettingsSetKey) {
      showToast('Cannot save key: Electron API missing.')
      return
    }
    const agentLabelText =
      (labelDraft || agentName(keyFormProvider)).trim() || agentName(keyFormProvider)
    if (!key && !hasKeyFor(keyFormProvider)) {
      showToast('Key field is empty — paste the key, then Save.')
      input?.focus()
      return
    }
    try {
      const result = await window.electronAPI.aiSettingsSetKey({
        key,
        provider: keyFormProvider,
        agentLabel: agentLabelText
      })
      if (!result?.ok) {
        showToast(`Save failed${result?.error ? `: ${result.error}` : ''}.`)
        return
      }
      setKeyDraft('')
      if (input) input.value = ''
      const snap = await window.electronAPI.aiSettingsGet?.()
      // Never clear sibling key flags on save — only Clear does that.
      setHasGroqKey(!!(snap?.hasGroqKey ?? result.hasGroqKey ?? hasGroqKey))
      setHasGoogleKey(!!(snap?.hasGoogleKey ?? result.hasGoogleKey ?? hasGoogleKey))
      setHasOpenRouterKey(
        !!(snap?.hasOpenRouterKey ?? result.hasOpenRouterKey ?? hasOpenRouterKey)
      )
      setHasNvidiaKey(!!(snap?.hasNvidiaKey ?? result.hasNvidiaKey ?? hasNvidiaKey))
      const labels = applyAgentLabels(result.agentLabels ?? snap?.agentLabels)
      const list = applySavedAgents(
        result.agents ?? snap?.agents,
        result.activeAgentId ?? snap?.activeAgentId ?? null
      )
      const savedProvider = toUiProvider(result.provider ?? keyFormProvider)
      setProvider(savedProvider)
      setKeyFormProvider(savedProvider)
      const active =
        (result.activeAgentId && list.find((a) => a.id === result.activeAgentId)) ||
        list.find((a) => a.name.toLowerCase() === agentLabelText.toLowerCase()) ||
        list.find((a) => a.provider === savedProvider) ||
        null
      const saved = active?.name || agentName(savedProvider, labels)
      setModel(saved)
      setLabelDraft(saved)
      setShowKeyForm(false)
      const namesKept = list.map((a) => a.name).join(', ')
      const rebound =
        typeof result.reboundMessage === 'string' ? ` ${result.reboundMessage}` : ''
      showToast(
        result.labelOnly
          ? `Agent name saved · ${saved}.${list.length > 1 ? ` Agents: ${namesKept}.` : ''}`
          : `${saved} API key saved (encrypted). Agents: ${namesKept || saved}.${rebound}`
      )
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Save failed')
    }
  }

  const clearProviderKey = async (): Promise<void> => {
    if (!window.electronAPI?.aiSettingsClearKey) return
    try {
      const result = await window.electronAPI.aiSettingsClearKey({ provider: keyFormProvider })
      setHasGroqKey(keyFormProvider === 'groq' ? false : !!result?.hasGroqKey)
      setHasGoogleKey(keyFormProvider === 'google' ? false : !!result?.hasGoogleKey)
      setHasOpenRouterKey(keyFormProvider === 'openrouter' ? false : !!result?.hasOpenRouterKey)
      setHasNvidiaKey(keyFormProvider === 'nvidia' ? false : !!result?.hasNvidiaKey)
      if (result?.agentLabels) applyAgentLabels(result.agentLabels)
      if (result?.agents) applySavedAgents(result.agents)
      setShowKeyForm(true)
      setKeyDraft('')
      setLabelDraft(agentName(keyFormProvider))
      if (keyInputRef.current) keyInputRef.current.value = ''
      const cleared = agentName(keyFormProvider)
      const agentsNote =
        result?.agents && result.agents.length
          ? ` Agents kept: ${result.agents.map((a) => a.name).join(', ')}.`
          : ''
      showToast(`${cleared} API key cleared.${agentsNote}`)
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Clear failed')
    }
  }

  const rejectProposal = (proposalId: string, note = 'Change apply nahi kiya.'): void => {
    setMessages((current) =>
      current.map((message) =>
        message.role === 'proposal' && message.proposal.id === proposalId
          ? { role: 'note' as const, text: note }
          : message
      )
    )
  }

  const approveTask = async (id: string): Promise<void> => {
    if (!window.electronAPI?.aiApproveTask) return
    setMessages((current) => current.filter((message) => message.role !== 'approval' || message.approval.id !== id))
    const result = await window.electronAPI.aiApproveTask({ id })
    const autoApply = result.ok && !!result.proposal && getSettings().autoApplyEdits
    reportAgentOutcome(result.ok && autoApply ? { ...result, proposal: undefined } : result)
    if (!result.ok) {
      setMessages((current) => [...current, { role: 'note', text: result.error }])
      return
    }
    const next: AgentMessage[] = []
    if (result.text) next.push({ role: 'assistant', text: result.text, tools: result.tools, download: result.download, preview: result.preview, code: result.code })
    if (result.proposal) {
      next.push({
        role: 'proposal',
        text: `Proposed change to ${result.proposal.fileName}`,
        proposal: result.proposal
      })
    }
    setMessages((current) => [...current, ...next])
    if (autoApply && result.proposal) await applyProposalRef.current(result.proposal)
  }

  const downloadProject = async (download: ProjectDownload): Promise<void> => {
    if (!window.electronAPI?.aiDownloadProject) return
    const result = await window.electronAPI.aiDownloadProject({
      zipPath: download.zipPath,
      folderName: download.folderName
    })
    setMessages((current) => [
      ...current,
      { role: 'note', text: result.ok ? 'Download save ho gaya.' : result.error }
    ])
  }

  const rejectTask = async (id: string): Promise<void> => {
    if (!window.electronAPI?.aiRejectTask) return
    const result = await window.electronAPI.aiRejectTask({ id })
    setMessages((current) => [
      ...current.filter((message) => message.role !== 'approval' || message.approval.id !== id),
      { role: 'note', text: result.ok ? result.text : result.error }
    ])
  }

  const applyProposal = async (proposal: AgentProposal): Promise<void> => {
    const target =
      (proposal.fileId ? files.find((f) => f.id === proposal.fileId) : null) ??
      files.find((f) => f.path && proposal.filePath && f.path === proposal.filePath) ??
      files.find((f) => f.name === proposal.fileName) ??
      (proposal.filePath ? null : activeFile)

    if (!target) {
      if (proposal.filePath && workspacePath && window.electronAPI?.aiApplyWrite) {
        const applied = await window.electronAPI.aiApplyWrite({
          workspaceRoot: workspacePath,
          path: proposal.filePath,
          content: proposal.proposedContent
        })
        if (!applied.ok) {
          rejectProposal(proposal.id, applied.error)
          return
        }
        rejectProposal(proposal.id, 'File likh di gayi.')
        showToast(`Wrote ${proposal.fileName}`)
        return
      }
      rejectProposal(proposal.id, 'File mil nahi rahi — dobara poochho.')
      return
    }
    if (proposal.version !== undefined && target.content !== proposal.originalContent) {
      rejectProposal(proposal.id, 'File badal gayi hai, dobara poochho.')
      return
    }

    setFiles((current) =>
      current.map((item) =>
        item.id === target.id
          ? { ...item, content: proposal.proposedContent, dirty: true }
          : item
      )
    )

    if (target.path && window.electronAPI?.writeFile) {
      try {
        await window.electronAPI.writeFile({ path: target.path, content: proposal.proposedContent })
        setFiles((current) =>
          current.map((item) => (item.id === target.id ? { ...item, dirty: false } : item))
        )
        rejectProposal(proposal.id, 'Apply ho gaya. Ctrl+Z se undo kar sakte ho.')
        showToast(`Applied edit to ${target.name}`)
        return
      } catch (error) {
        rejectProposal(
          proposal.id,
          error instanceof Error ? error.message : 'Apply nahi ho paya.'
        )
        return
      }
    }

    rejectProposal(proposal.id, 'Apply ho gaya (unsaved buffer). Save with Ctrl+S.')
  }
  // Auto-apply runs after a long request, so it needs the latest buffers.
  const applyProposalRef = useRef(applyProposal)
  applyProposalRef.current = applyProposal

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
        agentBusyRef.current ||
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

  /** Halt TTS playback and/or cancel listen/transcribe. */
  const stopVoiceActivity = (): Promise<void> => {
    chatQueue.hold()
    silenceRetryRef.current = false
    stopSpeaking()
    voiceListenRef.current?.cancel()
    voiceListenRef.current = null
    speakingRef.current = false
    voiceReplyRef.current = false
    voiceModeRef.current = false
    voiceTurnBusyRef.current = false
    agentBusyRef.current = false
    setAgentBusy(false)
    setIsVoiceActive(false)
    setVoicePhase('idle')
    resetCaption()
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
  haltWorkRef.current = stopVoiceActivity

  const chatQueue = useChatQueue({
    busy: agentBusy,
    isBusy: () => agentBusyRef.current,
    send: (message) => {
      voiceReplyRef.current = false
      return sendAgent(message.text, undefined, message)
    },
    stop: () => stopVoiceActivity()
  })

  const startNewAgentChat = (): void => {
    if (agentBusyRef.current) void stopVoiceActivity()
    chatQueue.clear()
    setMessages([])
    setAgentDraft('')
    setComposerFiles([])
    setComposerMcps([])
    setComposerMode(initialComposerMode())
    requestAnimationFrame(() => agentDraftRef.current?.focus())
  }

  const defaultModeRef = useRef(settings.defaultMode)
  useEffect(() => {
    if (defaultModeRef.current === settings.defaultMode) return
    defaultModeRef.current = settings.defaultMode
    if (!messages.length) setComposerMode(initialComposerMode())
  }, [settings.defaultMode])

  const sendAgent = async (
    overrideText?: string,
    attached?: ComposerFile[],
    queued?: QueuedMessage
  ): Promise<void> => {
    const sendingFiles = attached !== undefined
    const fromComposer = overrideText === undefined || sendingFiles
    const typed = (sendingFiles ? agentDraft : (overrideText ?? agentDraft)).trim()
    const raw =
      typed ||
      (fromComposer && (sendingFiles || composerFiles.length > 0)
        ? 'Read the attached file and respond based on its contents.'
        : '')
    if (!raw) return
    if (isStopCommand(raw)) {
      if (fromComposer) setAgentDraft('')
      haltWorkRef.current()
      return
    }
    if (/^(?:vox\s*dev|voxdev)$/i.test(raw.trim())) {
      return
    }
    if (fromComposer && !agentBusyRef.current) voiceReplyRef.current = false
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

    // A queued message must not wipe what the user is typing now.
    if (!queued) setAgentDraft('')
    if (fromComposer) {
      setComposerFiles([])
      setComposerMcps([])
      setPlusOpen(false)
    }
    if (agentBusyRef.current) {
      chatQueue.enqueue(text, question)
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
      if (!teamApi) {
        setKeyFormProvider(provider)
        setShowKeyForm(true)
      }
      setMessages((current) => [
        ...current,
        {
          role: 'note',
          text: teamApi
            ? 'Yeh agent team server par ready nahi hai.'
            : `Paste your ${provider === 'groq' ? 'Groq' : 'Google'} API key via API Key (in-app only), then Save. Other provider keys are kept.`
        }
      ])
      return
    }

    agentBusyRef.current = true
    setAgentBusy(true)
    if (!voiceReplyRef.current) void window.electronAPI?.wakeStopListen?.()
    const startedAt = performance.now()
    const isCurrent = chatQueue.beginTurn()
    let pendingSpeech = ''
    try {
      const attach =
        activeFile && !isSecretFileName(activeFile.name)
          ? {
              name: activeFile.name,
              path: activeFile.path,
              content: activeFile.content,
              version: activeFile.content.length
            }
          : null

      const result = await window.electronAPI.aiAsk({
        question,
        file: attach,
        model,
        provider,
        workspaceRoot: workspacePath || undefined
      })
      if (!isCurrent()) return
      // Only edits to the file sent with this request skip review.
      const autoApply =
        result.ok &&
        !!result.proposal &&
        !!attach &&
        getSettings().autoApplyEdits &&
        result.proposal.fileName === attach.name &&
        (result.proposal.filePath ?? '') === (attach.path ?? '') &&
        result.proposal.originalContent === attach.content
      reportAgentOutcome(result.ok && autoApply ? { ...result, proposal: undefined } : result)

      if (!result.ok) {
        if (/api key|auth failed/i.test(result.error)) {
          setKeyFormProvider(provider)
          setShowKeyForm(true)
        }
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
        setModel(result.switchedTo.name)
        if (getSettings().warningNotifications) setMessages((current) => [
          ...current,
          {
            role: 'note',
            text: `Token limit exceed ho gayi. ${result.switchedFrom?.name || 'Agent'} se ${result.switchedTo?.name} par switch kar diya.`
          }
        ])
      }

      const workedMs = Math.round(performance.now() - startedAt)
      const next: AgentMessage[] = []
      if (result.approval) {
        next.push({
          role: 'approval',
          text: result.text || 'Yeh task approval ka wait kar raha hai.',
          approval: result.approval,
          tools: result.tools
        })
      } else {
        if (result.text) {
          next.push({
            role: 'assistant',
            text: result.text,
            workedMs,
            tools: result.tools,
            download: result.download,
            preview: result.preview,
            code: result.code
          })
        }
        if (result.proposal) {
          next.push({
            role: 'proposal',
            text: `Proposed change to ${result.proposal.fileName}`,
            proposal: {
              ...result.proposal,
              fileId: activeFile?.id
            }
          })
        } else if (!result.text) {
          next.push({ role: 'assistant', text: '(empty reply)', workedMs, tools: result.tools })
        }
      }
      setMessages((current) => [...current, ...next])
      if (autoApply && result.proposal) {
        await applyProposalRef.current({ ...result.proposal, fileId: activeFile?.id })
      }
      if (voiceReplyRef.current && result.text) pendingSpeech = result.text
    } catch (error) {
      if (!isCurrent()) return
      const message = error instanceof Error ? error.message : String(error)
      reportAgentOutcome({ ok: false, error: message })
      setMessages((current) => [...current, { role: 'note', text: message }])
    } finally {
      agentBusyRef.current = false
      setAgentBusy(false)
      chatQueue.endTurn()
    }
    if (!isCurrent()) return
    if (pendingSpeech && getSettings().voiceChat && speechTextFromReply(pendingSpeech)) {
      speakingRef.current = true
      setVoicePhase('speaking')
      const spoken = await speakAssistantReply(pendingSpeech, voiceId)
      speakingRef.current = false
      voiceReplyRef.current = false
      setVoicePhase('idle')
      if (!spoken.ok) {
        setMessages((current) => [
          ...current,
          { role: 'note', text: `Voice TTS: ${spoken.error || 'failed'}` }
        ])
      }
    } else {
      voiceReplyRef.current = false
    }
    releaseCommandAudio()
    releaseWakeAudio()
    if (!voiceListenRef.current && !speakingRef.current && !isSpeaking()) {
      void resumeWakeIfFreeRef.current()
    }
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
    if (getSettings().voiceFeedbackSounds) void playListenCue()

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
          endVoiceTurn()
          return
        }
        wakeListenRetryRef.current = 0
        const dictated = splitVoiceSubmit(
          getSettings().voiceSubmitKeywords.length
            ? `${draftTextRef.current} ${finalText}`.trim()
            : finalText
        )
        if (!dictated.send || !dictated.text) {
          stopVoiceListen()
          resetCaption()
          setVoicePhase('idle')
          setAgentDraft(dictated.text)
          endVoiceTurn()
          requestAnimationFrame(() => agentDraftRef.current?.focus())
          return
        }
        pushCaption(dictated.text)
        stopVoiceListen()
        setIsVoiceActive(false)
        setAgentDraft(dictated.text)
        voiceReplyRef.current = true
        void (async () => {
          try {
            await sendAgent(dictated.text)
          } finally {
            if (!agentBusyRef.current && !speakingRef.current && !isSpeaking()) {
              voiceReplyRef.current = false
            }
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
          !agentBusyRef.current &&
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
        agentBusyRef.current ||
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
    if (agentBusyRef.current) {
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
        chatBusy: agentBusyRef.current,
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
              !agentBusyRef.current &&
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
        agentBusyRef.current ||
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
      showToast('ElevenLabs voice key saved (encrypted).')
    } else {
      showToast(result.error || 'Voice key save failed')
    }
  }

  const saveSerperKey = async (): Promise<void> => {
    const key = serperKeyDraft.trim()
    if (!key || !window.electronAPI?.aiSettingsSetSerperKey) return
    const result = await window.electronAPI.aiSettingsSetSerperKey({ key })
    setSerperKeyDraft('')
    if (result.ok) {
      setHasSerperKey(!!result.hasSerperKey)
      showToast('Serper web search key saved (encrypted).')
    } else {
      showToast(result.error || 'Serper key save failed')
    }
  }

  const openSettings = (tab?: string, setting?: string): void => {
    setSettingsOpen(false)
    setPaletteOpen(false)
    settingsNav.show(tab, setting)
  }

  const handleAction = (actionId: string): void => {
    const settingsTarget = SETTINGS_ACTIONS[actionId]
    if (settingsTarget) {
      openSettings(...settingsTarget)
      return
    }
    if (actionId === 'help:docs') {
      openDocs()
      return
    }
    if (actionId === 'file:new-text' || actionId === 'file:new-file') {
      createFile()
      return
    }
    if (actionId === 'view:toggle-terminal') {
      toggleTerminal()
      return
    }
    if (actionId === 'file:new-window' || actionId === 'file:new-agents-window') {
      const payload = { folderName: displayName, folderPath: workspacePath }
      if (window.electronAPI?.openIdeWindow) void window.electronAPI.openIdeWindow(payload)
      else showToast('New window is available in the Electron app.')
      return
    }
    if (actionId === 'file:close-editor') {
      if (settingsVisible) settingsNav.hide()
      else if (activeId) closeFile(activeId)
      return
    }
    if (actionId === 'file:close-folder') {
      setFolderOpen(false)
      setRootEntries([])
      setChildrenByPath({})
      setExpanded(new Set())
      setFiles([])
      setOpenIds([])
      setActiveId(null)
      return
    }
    if (actionId === 'file:close-window' || actionId === 'file:exit') {
      window.electronAPI?.windowClose?.()
      return
    }
    if (actionId === 'file:save' || actionId === 'file:save-as') {
      // Settings save themselves; don't write the hidden buffer behind them.
      if (settingsVisible) return
      void saveFile(activeFile)
      return
    }
    if (actionId === 'file:save-all') {
      void (async () => {
        for (const file of files.filter((item) => item.dirty)) {
          await saveFile(file)
        }
      })()
      return
    }
    if (actionId === 'file:auto-save') {
      updateSettings({ editorAutoSave: !getSettings().editorAutoSave })
      return
    }
    if (actionId === 'view:word-wrap') {
      updateSettings({ editorWordWrap: !getSettings().editorWordWrap })
      return
    }
    if (actionId === 'app:primary-sidebar' || actionId === 'view:explorer') {
      if (actionId === 'view:explorer') setSideView('explorer')
      setToggles((current) => ({
        ...current,
        primarySidebar: actionId === 'view:explorer' ? true : !current.primarySidebar
      }))
      return
    }
    if (actionId === 'view:search' || actionId === 'edit:find-in-files') {
      setSideView('search')
      setToggles((current) => ({ ...current, primarySidebar: true }))
      return
    }
    if (actionId === 'view:scm') {
      setSideView('scm')
      setToggles((current) => ({ ...current, primarySidebar: true }))
      return
    }
    if (actionId === 'view:run') {
      setSideView('run')
      setToggles((current) => ({ ...current, primarySidebar: true }))
      return
    }
    if (actionId === 'view:extensions' || actionId === 'pref:extensions') {
      setSideView('extensions')
      setToggles((current) => ({ ...current, primarySidebar: true }))
      return
    }
    if (actionId === 'app:secondary-sidebar') {
      setToggles((current) => ({ ...current, secondarySidebar: !current.secondarySidebar }))
      return
    }
    if (actionId === 'app:panel') {
      setToggles((current) => ({ ...current, bottomPanel: !current.bottomPanel }))
      return
    }
    if (actionId === 'view:terminal') {
      toggleTerminal()
      return
    }
    if (actionId === 'view:problems') {
      setPanelTab('problems')
      setToggles((current) => ({ ...current, bottomPanel: true }))
      return
    }
    if (actionId === 'view:output') {
      setPanelTab('output')
      setToggles((current) => ({ ...current, bottomPanel: true }))
      return
    }
    if (actionId === 'view:debug-console') {
      setPanelTab('debug')
      setToggles((current) => ({ ...current, bottomPanel: true }))
      return
    }
    if (actionId === 'app:status-bar') {
      updateSettings({ statusBar: !getSettings().statusBar })
      return
    }
    if (actionId === 'layout:single') {
      setEditorSplit('single')
      return
    }
    if (actionId === 'layout:split-right' || actionId === 'layout:two-cols') {
      setEditorSplit('right')
      return
    }
    if (actionId === 'layout:split-down' || actionId === 'layout:split-up') {
      setEditorSplit('down')
      return
    }
    if (actionId === 'app:zoom-in') {
      setZoom((value) => Math.min(160, value + 10))
      return
    }
    if (actionId === 'app:zoom-out') {
      setZoom((value) => Math.max(70, value - 10))
      return
    }
    if (actionId === 'app:zoom-reset') {
      setZoom(100)
      return
    }
    if (actionId === 'term:new' || actionId === 'term:split') {
      addTerminal()
      return
    }
    if (
      actionId === 'run:start' ||
      actionId === 'run:without-debug' ||
      actionId === 'run:run-file'
    ) {
      void runActiveFile()
      return
    }
    if (actionId === 'run:stop') {
      showToast('Stop: close the terminal tab or press Ctrl+C in the terminal')
      return
    }
    if (actionId === 'view:command-palette' || actionId === 'help:command-palette') {
      openCommandPalette()
      return
    }
    if (actionId.startsWith('file:recent:')) {
      showToast(actionId.slice('file:recent:'.length))
      return
    }
    showToast(actionId.split(':').slice(1).join(' ').replaceAll('-', ' ') || actionId)
  }

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 1600)
    return () => window.clearTimeout(timer)
  }, [toast])

  // F5 from the Full engine webview is forwarded by Electron main → preload.
  useEffect(() => {
    const api = window.electronAPI
    if (!api?.onRunActiveFile) return
    return api.onRunActiveFile(() => {
      void runActiveFile()
    })
  }, [runActiveFile])

  useEffect(() => {
    if (!toggles.autoSave || !activeFile?.dirty || !activeFile.path) return
    const timer = window.setTimeout(() => {
      void saveFile(activeFile)
    }, 900)
    return () => window.clearTimeout(timer)
    // intentionally depend on content dirty state
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toggles.autoSave, activeFile?.id, activeFile?.content, activeFile?.dirty, activeFile?.path])

  const onWindowKeyRef = useRef<(event: KeyboardEvent) => void>(() => {})
  onWindowKeyRef.current = (event: KeyboardEvent): void => {
      if (keyboardCaptured()) return
      const mod = event.ctrlKey || event.metaKey
      const target = event.target as HTMLElement | null
      const inTerminal = !!target?.closest?.(
        '.iwp-xterm-host, .xterm, .xterm-helper-textarea, .iwp-xterm-pane'
      )

      // When the integrated terminal is focused, leave shell keys alone
      // (Ctrl+C interrupt, Ctrl+V paste, Ctrl+L clear, Ctrl+A, Ctrl+Break, …).
      // Still allow a few IDE chrome shortcuts.
      if (inTerminal) {
        const terminalReserved =
          mod &&
          !event.altKey &&
          (event.code === 'KeyC' ||
            event.code === 'KeyV' ||
            event.code === 'KeyL' ||
            event.code === 'KeyA' ||
            event.code === 'KeyR' ||
            event.code === 'KeyD' ||
            event.code === 'KeyE' ||
            event.code === 'KeyU' ||
            event.code === 'KeyZ' ||
            event.code === 'KeyW' ||
            event.code === 'Pause' ||
            event.code === 'Cancel' ||
            event.key === 'Cancel')
        if (terminalReserved) return
      }

      if (event.key === 'Escape') {
        setPaletteOpen(false)
        setSettingsOpen(false)
        return
      }
      if (settingsVisible && mod && !event.shiftKey && !event.altKey && event.code === 'KeyW') {
        event.preventDefault()
        settingsNav.hide()
        return
      }
      const id = matchShortcut(event, 'ide')
      if (!id) return
      event.preventDefault()
      event.stopPropagation()
      if (id === 'settings') openSettings()
      else {
        const action = SHORTCUTS.find((item) => item.id === id)?.menu?.[0]
        if (action) handleAction(action)
      }
  }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => onWindowKeyRef.current(event)
    // Capture so Monaco / focused inputs do not swallow IDE shortcuts
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [])

  const keysFor = (id: string): string => shortcutFor(id, settings.shortcuts)
  const withKeys = (label: string, id: string): string =>
    keysFor(id) ? `${label} (${keysFor(id)})` : label

  const voiceButtonState: VoiceState =
    voicePhase === 'speaking' ? 'speaking' : voicePhase === 'idle' ? 'idle' : 'listening'

  return (
    <div
      className="iwp-shell"
      onMouseDown={(event) => {
        if (!(event.target as HTMLElement).closest('.iwp-settings-anchor')) setSettingsOpen(false)
      }}
    >
      <header className="iwp-titlebar">
        <div className="iwp-titlebar__left">
          <div className="iwp-logo-box">
            <img src={voxdevLogo} alt="" width={16} height={16} />
          </div>
          <IdeMenuBar
            toggles={toggles}
            recentFolders={folderOpen ? [displayName] : []}
            onAction={handleAction}
          />
          <button
            type="button"
            className="iwp-icon-btn"
            title={withKeys('Toggle Primary Side Bar', 'ide-sidebar')}
            aria-label={withKeys('Toggle Primary Side Bar', 'ide-sidebar')}
            aria-pressed={toggles.primarySidebar}
            onClick={() => setToggles((current) => ({ ...current, primarySidebar: !current.primarySidebar }))}
          >
            <LayoutIcon kind="left" on={toggles.primarySidebar} />
          </button>
        </div>
        <div className="iwp-titlebar__center">{folderOpen ? displayName : 'VOXDEV AI'}</div>
        <div className="iwp-titlebar__right">
          <div className="iwp-layout-toggles">
            <button
              type="button"
              className="iwp-icon-btn"
              title={withKeys('Toggle Panel', 'ide-panel')}
              aria-label={withKeys('Toggle Panel', 'ide-panel')}
              aria-pressed={toggles.bottomPanel}
              onClick={() => setToggles((current) => ({ ...current, bottomPanel: !current.bottomPanel }))}
            >
              <LayoutIcon kind="bottom" on={toggles.bottomPanel} />
            </button>
            <button
              type="button"
              className="iwp-icon-btn"
              title={withKeys('Toggle Secondary Side Bar', 'ide-agent')}
              aria-label={withKeys('Toggle Secondary Side Bar', 'ide-agent')}
              aria-pressed={toggles.secondarySidebar}
              onClick={() =>
                setToggles((current) => ({ ...current, secondarySidebar: !current.secondarySidebar }))
              }
            >
              <LayoutIcon kind="right" on={toggles.secondarySidebar} />
            </button>
            <div className="iwp-settings-anchor">
              <button
                type="button"
                className={`iwp-icon-btn ${settingsOpen ? 'is-active' : ''}`}
                title={withKeys('Settings', 'settings')}
                aria-label={withKeys('Settings', 'settings')}
                aria-expanded={settingsOpen}
                onMouseDown={(event) => event.stopPropagation()}
                onClick={() => setSettingsOpen((open) => !open)}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d={GEAR} />
                </svg>
              </button>
              {settingsOpen && (
                <div className="iwp-settings-menu" role="menu">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => openSettings()}
                  >
                    <span>Settings</span>
                    <span>{keysFor('settings')}</span>
                  </button>
                  <button type="button" role="menuitem" onClick={() => openSettings('shortcuts')}>
                    <span>Keyboard Shortcuts</span>
                    <span>{keysFor('shortcuts')}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => openSettings('appearance', 'theme')}
                  >
                    <span>Color Theme</span>
                  </button>
                  <button
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={toggles.statusBar}
                    onClick={() => handleAction('app:status-bar')}
                  >
                    <span>Status Bar</span>
                    <span>{toggles.statusBar ? 'On' : 'Off'}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={toggles.wordWrap}
                    onClick={() => handleAction('view:word-wrap')}
                  >
                    <span>Word Wrap</span>
                    <span>{keysFor('ide-wrap')}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={toggles.autoSave}
                    onClick={() => handleAction('file:auto-save')}
                  >
                    <span>Auto Save</span>
                    <span>{toggles.autoSave ? 'On' : 'Off'}</span>
                  </button>
                </div>
              )}
            </div>
            <button
              type="button"
              className="iwp-agents-btn"
              title="Agents Window"
              aria-label="Agents Window"
              onClick={() => setToggles((current) => ({ ...current, secondarySidebar: true }))}
            >
              <span>Agents Window</span>
              <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                <path d={OPEN_EXTERNAL} />
              </svg>
            </button>
          </div>
          <div className="iwp-win-controls">
            <button type="button" aria-label="Minimize" onClick={() => window.electronAPI?.windowMinimize?.()}>
              –
            </button>
            <button type="button" aria-label="Maximize" onClick={() => window.electronAPI?.windowMaximize?.()}>
              □
            </button>
            <button
              type="button"
              className="is-close"
              aria-label="Close"
              onClick={() => window.electronAPI?.windowClose?.()}
            >
              ×
            </button>
          </div>
        </div>
      </header>

      <div className="iwp-body">
        {toggles.primarySidebar && (
          <aside className="iwp-explorer">
            <div className="iwp-explorer__header">
              {sideView === 'explorer' && 'Explorer'}
              {sideView === 'search' && 'Search'}
              {sideView === 'scm' && 'Source Control'}
              {sideView === 'run' && 'Run'}
              {sideView === 'extensions' && 'Extensions'}
            </div>
            {sideView === 'explorer' && (
              <>
                <div className="iwp-explorer__folder-bar">
                  <div className="iwp-explorer__folder-title" title={workspacePath}>
                    {folderOpen ? displayName : 'No folder'}
                  </div>
                  {folderOpen && (
                    <div className="iwp-explorer__actions" role="toolbar" aria-label="Explorer actions">
                      <button
                        type="button"
                        className="iwp-explorer__action"
                        title="New File"
                        aria-label="New File"
                        onClick={() => beginExplorerCreate('file')}
                      >
                        <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                          <path d="M9.5 1H4.5A1.5 1.5 0 0 0 3 2.5v11A1.5 1.5 0 0 0 4.5 15h7a1.5 1.5 0 0 0 1.5-1.5V5.5L9.5 1zM9 2v3.5H12.5L9 2zM4.5 14a.5.5 0 0 1-.5-.5v-11a.5.5 0 0 1 .5-.5H8v4h4v7.5a.5.5 0 0 1-.5.5h-7z" />
                          <path d="M8.25 8v2.25H6v1.5h2.25V14h1.5v-2.25H12v-1.5H9.75V8h-1.5z" />
                        </svg>
                      </button>
                      <button
                        type="button"
                        className="iwp-explorer__action"
                        title="New Folder"
                        aria-label="New Folder"
                        onClick={() => beginExplorerCreate('folder')}
                      >
                        <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                          <path d="M1.5 2A1.5 1.5 0 0 0 0 3.5v9A1.5 1.5 0 0 0 1.5 14h13a1.5 1.5 0 0 0 1.5-1.5v-7A1.5 1.5 0 0 0 14.5 4H8.207L6.854 2.646A.5.5 0 0 0 6.5 2.5H1.5zm0 1h4.793l1.353 1.354A.5.5 0 0 0 8 4.5h6.5a.5.5 0 0 1 .5.5v7a.5.5 0 0 1-.5.5h-13a.5.5 0 0 1-.5-.5v-9a.5.5 0 0 1 .5-.5z" />
                          <path d="M8.25 6.5v2.25H6v1.5h2.25V12.5h1.5V10.25H12v-1.5H9.75V6.5h-1.5z" />
                        </svg>
                      </button>
                      <button
                        type="button"
                        className="iwp-explorer__action"
                        title="Refresh Explorer"
                        aria-label="Refresh Explorer"
                        onClick={() => {
                          void refreshExplorer()
                        }}
                      >
                        <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                          <path d="M13.5 8a5.5 5.5 0 1 1-1.52-3.78l.7-.7A6.5 6.5 0 1 0 14.5 8h-1z" />
                          <path d="M14 1.5v4h-4l1.65-1.65A5.48 5.48 0 0 0 8 2.5 5.5 5.5 0 0 0 2.5 8H1.5A6.5 6.5 0 0 1 13.05 3.05L14 1.5z" />
                        </svg>
                      </button>
                      <button
                        type="button"
                        className="iwp-explorer__action"
                        title="Collapse Folders in Explorer"
                        aria-label="Collapse Folders in Explorer"
                        onClick={collapseExplorer}
                      >
                        <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                          <path d="M2 3.5h12v1H2v-1zm2 4h8v1H4v-1zm-2 4h12v1H2v-1z" />
                        </svg>
                      </button>
                    </div>
                  )}
                </div>
                <div className="iwp-explorer__tree">
                  {folderOpen && createMode && (
                    <div className="iwp-explorer__create">
                      <input
                        className="iwp-explorer__create-input"
                        autoFocus
                        value={createDraft}
                        aria-label={createMode === 'file' ? 'New file name' : 'New folder name'}
                        placeholder={
                          createMode === 'file'
                            ? 'name.js / .ts / .py / .java / .xml / .pom…'
                            : 'Folder name'
                        }
                        onChange={(event) => setCreateDraft(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault()
                            void confirmExplorerCreate()
                          } else if (event.key === 'Escape') {
                            event.preventDefault()
                            cancelExplorerCreate()
                          }
                        }}
                        onBlur={() => {
                          if (createDraft.trim()) void confirmExplorerCreate()
                          else cancelExplorerCreate()
                        }}
                      />
                    </div>
                  )}
                  {folderOpen && explorerError && <div className="iwp-section-row">{explorerError}</div>}
                  {folderOpen &&
                    !explorerError &&
                    (rootEntries.length === 0 && !createMode ? (
                      <div className="iwp-section-row">Folder is empty. Use New File.</div>
                    ) : (
                      rootEntries.map((entry) => (
                        <ExplorerNode
                          key={entry.path}
                          entry={entry}
                          depth={0}
                          activePath={activeFile?.path}
                          expanded={expanded}
                          childrenByPath={childrenByPath}
                          onToggle={(path) => {
                            void toggleDir(path)
                          }}
                          onOpenFile={(item) => {
                            void openDiskFile(item)
                          }}
                        />
                      ))
                    ))}
                  {folderOpen && files.some((file) => !file.path) && (
                    <div className="iwp-explorer__sections">
                      <div className="iwp-section-row">Untitled</div>
                      {files
                        .filter((file) => !file.path)
                        .map((file) => (
                          <button
                            key={file.id}
                            type="button"
                            className={`iwp-tree-row ${file.id === activeId ? 'is-selected' : ''}`}
                            onClick={() => openFileInEditor(file)}
                          >
                            {file.dirty ? '● ' : ''}
                            {file.name}
                          </button>
                        ))}
                    </div>
                  )}
                </div>
              </>
            )}
            {sideView === 'search' && (
              <div className="iwp-explorer__tree">
                <input
                  className="iwp-term-form"
                  value={search}
                  placeholder="Search open files"
                  onChange={(event) => setSearch(event.target.value)}
                  style={{
                    width: '100%',
                    background: '#191919',
                    border: '1px solid #2b2b2b',
                    color: '#eee',
                    borderRadius: 6,
                    padding: '6px 8px'
                  }}
                />
                {visibleFiles.map((file) => (
                  <button
                    key={file.id}
                    type="button"
                    className="iwp-tree-row"
                    onClick={() => openFileInEditor(file)}
                  >
                    {file.name}
                  </button>
                ))}
              </div>
            )}
            {sideView === 'scm' && <SourceControlView root={workspacePath} onOpen={openPath} />}
            {sideView === 'run' && <div className="iwp-section-row">No debug configurations yet.</div>}
            {sideView === 'extensions' && <div className="iwp-section-row">Extensions will be added later.</div>}
          </aside>
        )}

        <section className="iwp-center">
          <div className="iwp-editor-column">
            <div className="iwp-engine-bar">
              {settingsNav.open ? (
                <div className="iwp-settings-tabs" role="tablist">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={!settingsVisible}
                    className={settingsVisible ? '' : 'is-active'}
                    onClick={showEditorTab}
                  >
                    VOXDEV Editor
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={settingsVisible}
                    className={`iwp-settings-tabs__main${settingsVisible ? ' is-active' : ''}`}
                    onClick={() => setSettingsInBack(false)}
                  >
                    VOXDEV Settings
                  </button>
                  <button
                    type="button"
                    aria-label="Close Settings"
                    title="Close"
                    className={`iwp-settings-tabs__close${settingsVisible ? ' is-active' : ''}`}
                    onClick={settingsNav.hide}
                  >
                    ×
                  </button>
                </div>
              ) : (
                <span>VOXDEV Editor</span>
              )}
              <div className="iwp-engine-bar__actions">
                <button
                  type="button"
                  className="iwp-run-btn"
                  title={withKeys('Run active file', 'ide-run')}
                  onClick={() => {
                    void runActiveFile()
                  }}
                >
                  ▶ Run
                </button>
              </div>
            </div>
            <div
              className="iwp-editor-stage iwp-editor-stage--workbench"
              data-split={editorSplit}
            >
              {!workspaceReady || !workspacePath ? (
                <div className="iwp-workbench-status">Starting workspace…</div>
              ) : !autoOpened ? (
                <div className="iwp-workbench-status">Preparing editor…</div>
              ) : workbenchError ? (
                <div className="iwp-workbench-status is-error">
                  <div className="iwp-workbench-status__error">{workbenchError}</div>
                  <button
                    type="button"
                    className="iwp-upgrade-btn"
                    onClick={() => {
                      setWorkbenchError(null)
                      setWorkbenchKey((key) => key + 1)
                    }}
                  >
                    Retry editor engine
                  </button>
                </div>
              ) : (
                <>
                  <WorkbenchEmbed
                    key={workbenchKey}
                    folderPath={workspacePath}
                    visible
                    openFilePath={activeFile?.path ?? null}
                    openSeq={engineOpenSeq}
                    onReady={() => setWorkbenchError(null)}
                    onContentReady={(ready) => setEngineContentReady(ready)}
                    onFailed={(message) => {
                      const text = message || 'Full editor engine failed to load'
                      setWorkbenchError(text)
                      setToast(text)
                    }}
                  />
                  {/* Instant host editor so the center is never blank black while the engine opens. */}
                  <HostMonacoFallback
                    visible={!!activeFile && (!engineContentReady || !activeFile.path)}
                    value={activeFile?.content ?? ''}
                    language={activeFile?.language || 'plaintext'}
                    path={activeFile?.path}
                    onChange={(next) => {
                      if (!activeFile) return
                      setFiles((current) =>
                        current.map((item) =>
                          item.id === activeFile.id ? { ...item, content: next, dirty: true } : item
                        )
                      )
                    }}
                  />
                </>
              )}
              {settingsNav.open && (
                <div className="iwp-settings-host" hidden={!settingsVisible}>
                  <SettingsPage
                    scope="ide"
                    target={settingsNav.target}
                    root={workspacePath}
                    onClose={settingsNav.hide}
                    onOpenFile={openPath}
                  />
                </div>
              )}
            </div>
          </div>

          {toggles.bottomPanel && (
            <div className="iwp-bottom-panel">
              <div className="iwp-bottom-panel__header">
                <div className="iwp-bottom-tabs">
                  {(['problems', 'output', 'debug', 'terminal'] as PanelTab[]).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      className={panelTab === tab ? 'is-active' : ''}
                      onClick={() => setPanelTab(tab)}
                    >
                      {tab[0].toUpperCase() + tab.slice(1)}
                    </button>
                  ))}
                </div>
                <div className="iwp-bottom-actions">
                  <button type="button" title="New terminal" onClick={addTerminal}>
                    +
                  </button>
                  <button
                    type="button"
                    title="Hide panel"
                    onClick={() => setToggles((current) => ({ ...current, bottomPanel: false }))}
                  >
                    ×
                  </button>
                </div>
              </div>
              <div className="iwp-terminal-body">
                <div className="iwp-terminal-output">
                  {/* Keep terminals mounted (visibility only) so xterm keeps size; Run targets pendingRun.termKey. */}
                  {termTabs.map((tab) => {
                    const isActivePane = panelTab === 'terminal' && tab.key === activeTermKey
                    const isRunTarget = pendingRun?.termKey === tab.key
                    return (
                      <div
                        key={tab.key}
                        className={`iwp-xterm-pane ${isActivePane ? 'is-active' : ''}`}
                        data-term-key={tab.key}
                        data-run-target={isRunTarget ? '1' : '0'}
                        aria-hidden={!isActivePane}
                      >
                        <IdeTerminal
                          sessionKey={tab.key}
                          cwd={workspacePath || 'C:\\Projects\\VOXDEV-AI'}
                          active={isActivePane && toggles.bottomPanel}
                          runCommand={isRunTarget ? pendingRun?.command ?? null : null}
                          runId={isRunTarget ? pendingRun?.id ?? null : null}
                          onRunCommandConsumed={() =>
                            setPendingRun((current) =>
                              current && current.termKey === tab.key ? null : current
                            )
                          }
                        />
                      </div>
                    )
                  })}
                  {panelTab === 'problems' && <div className="iwp-term-muted">No problems detected.</div>}
                  {panelTab === 'output' && <div className="iwp-term-muted">Output is empty.</div>}
                  {panelTab === 'debug' && <div className="iwp-term-muted">Debug console is idle.</div>}
                </div>
                {panelTab === 'terminal' && (
                  <div className="iwp-terminal-list">
                    {termTabs.map((tab) => (
                      <div key={tab.key} className="iwp-terminal-list__row">
                        <button
                          type="button"
                          className={tab.key === activeTermKey ? 'is-active' : ''}
                          onClick={() => setActiveTermKey(tab.key)}
                        >
                          {tab.title}
                        </button>
                        {termTabs.length > 1 && (
                          <button
                            type="button"
                            className="iwp-term-close"
                            aria-label={`Close ${tab.title}`}
                            onClick={() => closeTerminal(tab.key)}
                          >
                            ×
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </section>

        {toggles.secondarySidebar && (
          <aside className="iwp-agent-panel">
            <div className="iwp-agent-header">
              <span>New Agent</span>
              <div className="iwp-agent-header__actions">
                {messages.length > 0 && (
                  <button type="button" title="New chat" aria-label="New chat" onClick={startNewAgentChat}>
                    +
                  </button>
                )}
                <button
                  type="button"
                  title="Hide agent"
                  aria-label="Hide agent"
                  onClick={() => setToggles((current) => ({ ...current, secondarySidebar: false }))}
                >
                  ×
                </button>
              </div>
            </div>
            {showKeyForm && !teamApi && (
              <div className="iwp-agent-keyform" role="region" aria-label="API key">
                <strong className="iwp-agent-keyform__title">
                  {agentName(keyFormProvider)} API key
                </strong>
                <div className="iwp-agent-keyform__providers">
                  <button
                    type="button"
                    className={keyFormProvider === 'groq' ? 'is-active' : ''}
                    onClick={() => {
                      setKeyFormProvider('groq')
                      setLabelDraft(agentName('groq'))
                    }}
                  >
                    {agentName('groq')} {hasGroqKey ? '✓' : ''}
                  </button>
                  <button
                    type="button"
                    className={keyFormProvider === 'google' ? 'is-active' : ''}
                    onClick={() => {
                      setKeyFormProvider('google')
                      setLabelDraft(agentName('google'))
                    }}
                  >
                    {agentName('google')} {hasGoogleKey ? '✓' : ''}
                  </button>
                  <button
                    type="button"
                    className={keyFormProvider === 'openrouter' ? 'is-active' : ''}
                    onClick={() => {
                      setKeyFormProvider('openrouter')
                      setLabelDraft(agentName('openrouter'))
                    }}
                  >
                    {agentName('openrouter')} {hasOpenRouterKey ? '✓' : ''}
                  </button>
                  <button
                    type="button"
                    className={keyFormProvider === 'nvidia' ? 'is-active' : ''}
                    onClick={() => {
                      setKeyFormProvider('nvidia')
                      setLabelDraft(agentName('nvidia'))
                    }}
                  >
                    {agentName('nvidia')} {hasNvidiaKey ? '✓' : ''}
                  </button>
                </div>
                <label htmlFor="iwp-agent-name">Agent name</label>
                <input
                  id="iwp-agent-name"
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={40}
                  placeholder={DEFAULT_AGENT_LABELS[keyFormProvider]}
                  value={labelDraft}
                  onChange={(event) => setLabelDraft(event.target.value)}
                />
                <label htmlFor="iwp-api-key">
                  Paste in the app only — pick the matching tab (sk-or-… = OpenRouter, nvapi-… = NVIDIA)
                </label>
                <input
                  id="iwp-api-key"
                  ref={keyInputRef}
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={
                    keyFormProvider === 'groq'
                      ? 'gsk_…'
                      : keyFormProvider === 'openrouter'
                        ? 'sk-or-…'
                        : keyFormProvider === 'nvidia'
                          ? 'nvapi-…'
                          : 'AIza…'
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
                />
                <div className="iwp-agent-keyform__actions">
                  <button
                    type="button"
                    onClick={(event) => {
                      event.preventDefault()
                      event.stopPropagation()
                      void saveProviderKey()
                    }}
                  >
                    Save key
                  </button>
                  {hasKeyFor(keyFormProvider) && (
                    <button type="button" onClick={() => void clearProviderKey()}>
                      Clear
                    </button>
                  )}
                  <button type="button" onClick={() => setShowKeyForm(false)}>
                    {hasKeyFor(keyFormProvider) ? 'Close' : 'Later'}
                  </button>
                </div>
                <p className="iwp-agent-keyform__hint">
                  Encrypted in userData/ai-settings/agent-keys + gitignored .voxdev/secrets/agent-keys, named after each agent. Saving one never
                  removes the other. Form stays hidden once keys are saved.
                </p>
                <hr className="iwp-agent-keyform__sep" />
                <strong>Voice TTS — {voiceProviderLabel}</strong>
                <p className="iwp-agent-keyform__hint">
                  ElevenLabs key lives in <code>.env</code> as <code>ELEVENLABS_API_KEY</code>. A saved{' '}
                  <code>voice.key</code> is optional and does not replace the chat key.
                  {hasVoiceKey ? ' Key on file.' : ' Using .env.'}
                </p>
                <label htmlFor="iwp-voice-key">Voice / ElevenLabs key</label>
                <input
                  id="iwp-voice-key"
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
                <div className="iwp-agent-keyform__actions">
                  <button type="button" onClick={() => void saveVoiceKey()}>
                    Save voice key
                  </button>
                  {hasVoiceKey && (
                    <button
                      type="button"
                      onClick={() => {
                        void window.electronAPI?.aiSettingsClearVoiceKey?.().then((snap) => {
                          setHasVoiceKey(!!snap.hasVoiceKey)
                        })
                      }}
                    >
                      Clear voice key
                    </button>
                  )}
                </div>
                <hr className="iwp-agent-keyform__sep" />
                <strong>Web search</strong>
                <p className="iwp-agent-keyform__hint">
                  Search is Electron app se DuckDuckGo par chalti hai. Serper key optional fallback
                  hai. Chat mein key mat paste karo.
                  {hasSerperKey ? ' Fallback key on file.' : ' Fallback key missing.'}
                </p>
                <label htmlFor="iwp-serper-key">Serper API key</label>
                <input
                  id="iwp-serper-key"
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
                <div className="iwp-agent-keyform__actions">
                  <button type="button" onClick={() => void saveSerperKey()}>
                    Save Serper key
                  </button>
                  {hasSerperKey && (
                    <button
                      type="button"
                      onClick={() => {
                        void window.electronAPI?.aiSettingsClearSerperKey?.().then((snap) => {
                          setHasSerperKey(!!snap.hasSerperKey)
                        })
                      }}
                    >
                      Clear Serper key
                    </button>
                  )}
                </div>
              </div>
            )}
            <div
              ref={agentChatScrollRef}
              className="iwp-agent-messages"
              data-chat-order="oldest-top"
              data-chat-anchor="bottom"
            >
              <div className="iwp-agent-messages__pin">
              {messages.length === 0 && (
                <ChatPlainMessage
                  role="note"
                  className="iwp-msg iwp-msg--note"
                  text={`Ask anything — replies use ${provider === 'groq' ? 'Groq' : 'Google Gemini'}. Pick any model from providers you have keys for in the list below.`}
                />
              )}
              {messages.length === 0 && <RotatingTips scope="ide" />}
              {/* Oldest → newest (array order); never reverse */}
              {messages.map((message, index) => {
                if (message.role === 'approval') {
                  return (
                    <div
                      key={`approval-${message.approval.id}-${index}`}
                      className="iwp-msg iwp-msg--proposal"
                      data-chat-index={index}
                    >
                      <ChatPlainMessage role="assistant" text={message.text} tools={message.tools} actions={false} />
                      <div className="iwp-proposal__actions">
                        <button
                          type="button"
                          className="iwp-proposal__apply"
                          onClick={() => void approveTask(message.approval.id)}
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          className="iwp-proposal__reject"
                          onClick={() => void rejectTask(message.approval.id)}
                        >
                          Reject
                        </button>
                      </div>
                    </div>
                  )
                }
                if (message.role === 'proposal') {
                  return (
                    <div
                      key={`proposal-${message.proposal.id}-${index}`}
                      className="iwp-msg iwp-msg--proposal"
                      data-chat-index={index}
                    >
                      <ChatPlainMessage role="assistant" text={message.text} actions={false} />
                      <DiffPreview className="iwp-proposal__diff" diff={message.proposal.diffPreview} />
                      <div className="iwp-proposal__actions">
                        <button
                          type="button"
                          className="iwp-proposal__apply"
                          onClick={() => void applyProposal(message.proposal)}
                        >
                          Apply
                        </button>
                        <button
                          type="button"
                          className="iwp-proposal__reject"
                          onClick={() => rejectProposal(message.proposal.id)}
                        >
                          Reject
                        </button>
                      </div>
                    </div>
                  )
                }
                return (
                  <div key={`m-${index}-${message.role}`}>
                  <ChatPlainMessage
                    role={message.role}
                    text={message.text}
                    workedMs={message.workedMs}
                    tools={message.tools}
                    data-chat-index={index}
                    onBranch={
                      message.role === 'assistant' ? () => setAgentDraft(message.text) : undefined
                    }
                    onRetry={
                      message.role === 'assistant'
                        ? () => {
                            for (let i = index - 1; i >= 0; i -= 1) {
                              const earlier = messages[i]
                              if (earlier?.role === 'user') {
                                void sendAgent(earlier.text)
                                return
                              }
                            }
                          }
                        : undefined
                    }
                    className={`iwp-msg ${
                      message.role === 'user'
                        ? 'iwp-msg--user'
                        : message.role === 'note'
                          ? 'iwp-msg--note'
                          : 'iwp-msg--assistant'
                    }`}
                  />
                  {'preview' in message && message.preview ? (
                    <ProjectPreview url={message.preview.url} title={message.preview.folderName} />
                  ) : null}
                  {'code' in message && message.code ? (
                    <ChatPlainMessage role="assistant" text={message.code} actions={false} />
                  ) : null}
                  {'download' in message && message.download ? (
                    <ProjectZipCard
                      name={message.download.folderName}
                      onDownload={() => void downloadProject(message.download!)}
                    />
                  ) : null}
                  </div>
                )
              })}
              {agentBusy && (
                <ChatPlainMessage role="note" text="Thinking…" className="iwp-msg iwp-msg--note" />
              )}
              <div ref={agentMessagesEndRef} data-chat-end="" />
              </div>
            </div>
            <VoiceCaption
              text={voiceCaption}
              live={voicePhase === 'listening' || voicePhase === 'transcribing'}
            />
            <div className="vx-slot" ref={setApprovalsSlot} />
            <QueueList
              queue={chatQueue.queue}
              paused={chatQueue.paused}
              onSend={chatQueue.sendNow}
              onRemove={chatQueue.remove}
              onResume={chatQueue.resume}
            />
            <div className={`iwp-agent-composer${composerFiles.length > 0 ? ' iwp-agent-composer--files' : ''}`}>
              <ComposerFileCards
                files={composerFiles}
                onRemove={(name) =>
                  setComposerFiles((current) => current.filter((file) => file.name !== name))
                }
              />
              <ComposerContextChips
                mode={composerMode}
                mcps={composerMcps}
                onClearMode={() => chooseMode(null)}
                onRemoveMcp={(id) =>
                  setComposerMcps((current) => current.filter((mcp) => mcp.id !== id))
                }
              />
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
                className="iwp-add-btn"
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
              <textarea
                ref={agentDraftRef}
                rows={1}
                placeholder={agentBusy ? 'Add a follow-up' : ''}
                value={agentDraft}
                onChange={(event) => {
                  setAgentDraft(event.target.value)
                  syncComposerTextareaHeight(event.target, 120)
                }}
                onKeyDown={(event) => {
                  if (isSendKey(event)) {
                    event.preventDefault()
                    void sendAgent()
                  }
                }}
              />
              <div className="iwp-agent-composer__right">
                <div className="iwp-agent-composer__agent" style={{ position: 'relative' }}>
                  <ComposerAutoPicker
                    buttonClassName="iwp-model-btn"
                    agents={filterPickerAgents(savedAgents, {
                      hasKeyFor: (provider) => hasKeyFor(provider as AgentProvider),
                      teamApi,
                      teamAgents
                    }).filter((agent) => !settings.disabledAgents.includes(agent.id)).map((agent) => ({
                      id: agent.id,
                      name: agent.name,
                      provider: agent.provider,
                      family:
                        agent.model === 'recursive/flint-v1.1:free'
                          ? 'Coding agent'
                          : agent.model === '~recursive/flint-latest:free'
                            ? 'Flint alias'
                            : agent.model === 'liquid/lfm-3-1.7b:free'
                              ? 'Lightweight agent'
                              : agent.model === 'z-ai/glm-5.3-flash'
                                ? 'NVIDIA Build'
                                : agent.model === 'openai/gpt-oss-120b'
                                  ? 'Groq'
                                  : agent.model === 'gemini-3.5-flash-lite'
                                    ? 'Google'
                                    : PROVIDER_FAMILY[agent.provider],
                      configured: hasKeyFor(agent.provider)
                    }))}
                    activeAgentId={activeAgentId}
                    onPickAgent={(agent) =>
                      void selectAgentProvider(agent.provider as AgentProvider, {
                        agentId: agent.id,
                        agentName: agent.name
                      })
                    }
                    onSelectAuto={selectAuto}
                  />
                </div>
                {settings.voiceChat && (
                <button
                  type="button"
                  className={`iwp-mic-btn ${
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
                          : `Voice assistant — ${voiceProviderLabel}`
                  }
                  aria-label="Voice assistant"
                  aria-pressed={isVoiceActive}
                  disabled={agentBusy || voicePhase === 'transcribing' || voicePhase === 'speaking'}
                  onClick={() => void toggleVoiceMode()}
                >
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <rect x="5.8" y="2" width="4.4" height="7.5" rx="2.2" fill="currentColor" />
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
                    className="iwp-voice-stop-btn"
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
                {agentBusy && voicePhase === 'idle' && !agentDraft.trim() ? (
                  <StopButton onStop={() => void stopVoiceActivity()} />
                ) : agentBusy && voicePhase === 'idle' ? (
                  <SendButton onSend={() => void sendAgent()} />
                ) : !settings.voiceChat ? (
                  <SendButton
                    disabled={!agentDraft.trim() && !composerFiles.length}
                    onSend={() => void sendAgent()}
                  />
                ) : (
                  <VoxdevWave
                    state={voiceButtonState}
                    size={30}
                    onClick={() => {
                      if (agentDraft.trim() && voicePhase === 'idle') void sendAgent()
                      else void toggleVoiceMode()
                    }}
                  />
                )}
              </div>
            </div>
            <UsageSummaryBar />
          </aside>
        )}
        {/* Stays mounted while the agent panel is hidden, so no request is missed. */}
        <ToolApprovals
          slot={approvalsSlot}
          onShow={() => setToggles((current) => ({ ...current, secondarySidebar: true }))}
        />
      </div>

      {toggles.statusBar && (
        <footer className="iwp-statusbar">
          <span>{folderOpen ? displayName : 'No folder'}</span>
          <div className="iwp-statusbar__right">
            <span>
              Ln {cursor.line}, Col {cursor.col}
            </span>
            <span>{activeFile?.language ?? 'plaintext'}</span>
            <span>{toggles.wordWrap ? 'Wrap' : 'No wrap'}</span>
            <span>{zoom}%</span>
          </div>
        </footer>
      )}

      {paletteOpen && (
        <div
          className="iwp-palette-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setPaletteOpen(false)
          }}
        >
          <div className="iwp-palette" role="dialog" aria-label="Command Palette">
            <div className="iwp-palette__title">Show All Commands</div>
            <div className="iwp-palette__list">
              <button
                type="button"
                className="iwp-palette__item"
                onClick={() => {
                  createFile()
                }}
              >
                <span>New Text File</span>
                <kbd>{keysFor('ide-new-file')}</kbd>
              </button>
              <button
                type="button"
                className="iwp-palette__item"
                onClick={() => {
                  void runActiveFile()
                  setPaletteOpen(false)
                }}
              >
                <span>Run File</span>
                <kbd>{keysFor('ide-run')}</kbd>
              </button>
              <button
                type="button"
                className="iwp-palette__item"
                onClick={() => {
                  toggleTerminal()
                }}
              >
                <span>Toggle Terminal</span>
                <kbd>{keysFor('ide-terminal')}</kbd>
              </button>
              <button
                type="button"
                className="iwp-palette__item"
                onClick={() => {
                  addTerminal()
                  setPaletteOpen(false)
                }}
              >
                <span>New Terminal</span>
              </button>
              <button
                type="button"
                className="iwp-palette__item"
                onClick={() => {
                  setSideView('explorer')
                  setToggles((current) => ({ ...current, primarySidebar: true }))
                  setPaletteOpen(false)
                }}
              >
                <span>Focus Explorer</span>
                <kbd>{keysFor('ide-explorer')}</kbd>
              </button>
              <button
                type="button"
                className="iwp-palette__item"
                onClick={() => {
                  void saveFile(activeFile)
                  setPaletteOpen(false)
                }}
              >
                <span>Save File</span>
                <kbd>{keysFor('ide-save')}</kbd>
              </button>
              <button
                type="button"
                className="iwp-palette__item"
                onClick={() => {
                  handleAction('view:word-wrap')
                  setPaletteOpen(false)
                }}
              >
                <span>Toggle Word Wrap</span>
                <kbd>{keysFor('ide-wrap')}</kbd>
              </button>
              <button type="button" className="iwp-palette__item" onClick={() => openSettings()}>
                <span>Open VOXDEV Settings</span>
                <kbd>{keysFor('settings')}</kbd>
              </button>
              <button type="button" className="iwp-palette__item" onClick={() => openSettings('editor')}>
                <span>Open Editor Settings</span>
              </button>
              <button type="button" className="iwp-palette__item" onClick={() => openSettings('shortcuts')}>
                <span>Open Keyboard Shortcuts</span>
                <kbd>{keysFor('shortcuts')}</kbd>
              </button>
            </div>
            <div className="iwp-palette__hint">Esc to close</div>
          </div>
        </div>
      )}

      {toast && <div className="iwp-toast">{toast}</div>}
    </div>
  )
}

export default IdeWindowPage
