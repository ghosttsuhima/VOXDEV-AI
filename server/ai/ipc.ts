import { BrowserWindow, dialog, ipcMain, type IpcMainInvokeEvent } from 'electron'
import { copyFile } from 'fs/promises'
import {
  askAI,
  DEFAULT_GEMINI_MODEL,
  DEFAULT_GROQ_MODEL,
  DEFAULT_OPENROUTER_MODEL,
  normalizeOpenRouterModel,
  getDefaultModelForProvider,
  type AiProvider
} from './askAI'
import { listConfiguredProviderModels } from './listModels'
import { appendTurn, clearHistory, getHistory } from './history'
import {
  FLINT_11_MODEL,
  FLINT_LATEST_MODEL,
  INTELLECT_4_MODEL,
  INTELLECT_4_PAID_MODEL,
  RAVEN_1_MODEL,
  TOOLCALL_FAST_MODEL,
  TOOLCALL_MODEL,
  LINGDT_MODEL,
  LFM3_MODEL,
  GLM_FLASH_MODEL,
  isChatCapableModel,
  isDecisionModel,
  isRavenModel,
  isToolcallModel
} from './builtinAgents'
import { evaluateWithRaven } from './raven'
import { evaluateWithLingdt } from './lingdt'
import { runToolcallAgent } from './tools/agentLoop'
import { buildUserPrompt, createProposedEdit, isSecretFileName, previewDiff } from './edits'
import { applyApprovedWrite } from './tools/workspaceFs'
import { attachNamedPcFiles, attachPlaceRead } from './tools/namedFile'
import { attachOwnCodebase, ownCodebaseRoot } from './tools/codebase'
import { tryCreateFromRequest } from './tools/createRequest'
import { tryDeleteFromRequest } from './tools/deleteRequest'
import {
  asksForPath,
  dropPathAsks,
  isChatCodeRequest,
  isCodingTask,
  isFolderCreateRequest,
  isPlainTalk,
  isProjectCreateRequest,
  isProjectShowRequest
} from './tools/plainTalk'
import { placeFolder, resolveTaskFolder } from './tools/places'
import {
  createNamedProject,
  downloadsFolder,
  isAllowedProjectZip,
  type ProjectDownload
} from './tools/projectCreate'
import {
  lastCreatedProject,
  startProjectPreview,
  type ProjectPreview
} from './tools/projectPreview'
import { speechTextFromReply } from '../../shared/speechText'
import { clearPendingTask, getPendingTask, savePendingTask, takePendingTask } from './tools/pendingTask'
import { approvalText, isApproveReply, isRejectReply, needsApproval } from './tools/taskApproval'
import { basename } from 'path'
import {
  clearProviderApiKey,
  ensureBuiltinAgents,
  getActiveAgent,
  getDefaultModel,
  getApiKeyForAgent,
  getProviderApiKey,
  getElevenLabsFileKey,
  getVoiceApiKey,
  getVoiceSettings,
  listSavedAgents,
  readAiConfig,
  findAgentByName,
  resolveProviderFromSavedAgents,
  upsertSavedAgent,
  setProviderApiKey,
  writeAiConfig
} from '../ai-settings/store'
import {
  ELEVENLABS_VOICE_MODEL,
  ELEVENLABS_VOICE_PROVIDER_LABEL,
  elevenLabsKeyCandidates,
  synthesizeElevenLabs,
  type TtsResult
} from './tts'
import { convertElevenLabsSpeech } from './sts'
import { elevenLabsSttKeys, transcribeSpeech, type SttResult } from './stt'
import { abortTask, beginTask, isTaskAborted } from './tools/taskAbort'
import {
  answerApproval,
  approveWrite,
  beginPolicyTask,
  cancelApprovals,
  formatAgentEdit,
  isInside,
  readBlockReason,
  setPolicyRoot,
  takeTrace
} from './tools/policy'
import { getPrefs, recordUsage, usageLimitReached } from '../appSettings/store'
import type { ToolApprovalDecision, ToolCallTrace } from '../../shared/appPrefs'
import {
  assertKeyMatchesProvider,
  coerceProviderForKey,
  detectKeyKind,
  providerDisplayName
} from '../ai-settings/keyFingerprint'
import { TEAM_KEY, refreshTeamApi, teamApiConfigured, teamVoiceReady, teamVoiceRequest } from './teamApi'
import { romanizeSpeechText } from './romanizeSpeech'

export type AiAskFile = {
  name: string
  path?: string
  content: string
  version?: number
}

export type AiAskPayload = {
  question: string
  file?: AiAskFile | null
  model?: string
  provider?: AiProvider
  workspaceRoot?: string
}

export type AiAskResult =
  | {
      ok: true
      text: string
      proposal?: {
        id: string
        fileName: string
        filePath?: string
        originalContent: string
        proposedContent: string
        version?: number
        diffPreview: string
      }
      switchedFrom?: { name: string; provider: AiProvider }
      switchedTo?: { id: string; name: string; provider: AiProvider }
      approval?: { id: string; path: string; summary: string }
      download?: ProjectDownload
      preview?: ProjectPreview
      code?: string
      tools?: ToolCallTrace[]
    }
  | { ok: false; error: string }

const UI_MODEL_MAP: Record<string, { provider: AiProvider; model: string }> = {
  Auto: { provider: 'groq', model: DEFAULT_GROQ_MODEL },
  Groq: { provider: 'groq', model: DEFAULT_GROQ_MODEL },
  Google: { provider: 'google', model: DEFAULT_GEMINI_MODEL },
  OpenRouter: { provider: 'openrouter', model: DEFAULT_OPENROUTER_MODEL },
  'GPT OSS 120B': { provider: 'groq', model: DEFAULT_GROQ_MODEL },
  'GPT-OSS 120B': { provider: 'groq', model: DEFAULT_GROQ_MODEL },
  'Llama 3.3 70B': { provider: 'groq', model: DEFAULT_GROQ_MODEL },
  'Groq Llama 3.3': { provider: 'groq', model: DEFAULT_GROQ_MODEL },
  'llama-3.3-70b-versatile': { provider: 'groq', model: DEFAULT_GROQ_MODEL },
  [DEFAULT_GROQ_MODEL]: { provider: 'groq', model: DEFAULT_GROQ_MODEL },
  'Gemini 3.8 Flash': { provider: 'google', model: DEFAULT_GEMINI_MODEL },
  'Gemini 3.5 Flash-Lite': { provider: 'google', model: DEFAULT_GEMINI_MODEL },
  'Gemini 2.5 Flash': { provider: 'google', model: DEFAULT_GEMINI_MODEL },
  'Gemini 2.5 Pro': { provider: 'google', model: 'gemini-2.5-pro' },
  'gemini-3.8-flash': { provider: 'google', model: DEFAULT_GEMINI_MODEL },
  'gemini-2.5-flash': { provider: 'google', model: DEFAULT_GEMINI_MODEL },
  [DEFAULT_GEMINI_MODEL]: { provider: 'google', model: DEFAULT_GEMINI_MODEL },
  [DEFAULT_OPENROUTER_MODEL]: { provider: 'openrouter', model: DEFAULT_OPENROUTER_MODEL },
  'INTELLECT-4': { provider: 'openrouter', model: INTELLECT_4_MODEL },
  [INTELLECT_4_MODEL]: {
    provider: 'openrouter',
    model: INTELLECT_4_MODEL
  },
  [INTELLECT_4_PAID_MODEL]: {
    provider: 'openrouter',
    model: INTELLECT_4_PAID_MODEL
  },
  'RAVEN-1': { provider: 'openrouter', model: RAVEN_1_MODEL },
  [RAVEN_1_MODEL]: { provider: 'openrouter', model: RAVEN_1_MODEL },
  'Toolcall Fast': { provider: 'openrouter', model: TOOLCALL_FAST_MODEL },
  [TOOLCALL_FAST_MODEL]: { provider: 'openrouter', model: TOOLCALL_FAST_MODEL },
  'Toolcall 2': { provider: 'openrouter', model: TOOLCALL_MODEL },
  Toolcall: { provider: 'openrouter', model: TOOLCALL_MODEL },
  [TOOLCALL_MODEL]: { provider: 'openrouter', model: TOOLCALL_MODEL },
  'Flint Latest': { provider: 'openrouter', model: FLINT_LATEST_MODEL },
  [FLINT_LATEST_MODEL]: { provider: 'openrouter', model: FLINT_LATEST_MODEL },
  'Flint 1.1': { provider: 'openrouter', model: FLINT_11_MODEL },
  [FLINT_11_MODEL]: { provider: 'openrouter', model: FLINT_11_MODEL },
  'LingDT Decision Fast': { provider: 'openrouter', model: LINGDT_MODEL },
  [LINGDT_MODEL]: { provider: 'openrouter', model: LINGDT_MODEL },
  'LFM3-1.7B': { provider: 'openrouter', model: LFM3_MODEL },
  [LFM3_MODEL]: { provider: 'openrouter', model: LFM3_MODEL },
  'GLM-5.3-Flash': { provider: 'nvidia', model: GLM_FLASH_MODEL },
  'glm-5-3-flash': { provider: 'nvidia', model: GLM_FLASH_MODEL },
  [GLM_FLASH_MODEL]: { provider: 'nvidia', model: GLM_FLASH_MODEL },
  'meta/muse-ember-1.1:free': { provider: 'openrouter', model: DEFAULT_OPENROUTER_MODEL },
  'meta/muse-ember': { provider: 'openrouter', model: DEFAULT_OPENROUTER_MODEL }
}

function inferProviderFromModelId(modelId: string): AiProvider | null {
  const id = modelId.trim().toLowerCase()
  if (!id) return null
  if (id.startsWith('gemini') || id.startsWith('models/gemini')) return 'google'
  if (
    id.includes('muse-ember') ||
    id.includes('openrouter') ||
    id.includes('prime-intellect') ||
    id.includes('langchain/') ||
    id.includes('scaledown/') ||
    id.includes('recursive/') ||
    id.includes('antdigital/') ||
    id.includes('liquid/') ||
    id.includes('z-ai/') ||
    id.includes('glm-5.3-flash') ||
    id.includes('glm-5-3-flash') ||
    id.startsWith('~')
  ) {
    return id.includes('z-ai/') || id.includes('glm-5.3-flash') || id.includes('glm-5-3-flash')
      ? 'nvidia'
      : 'openrouter'
  }
  if (
    id.includes('llama') ||
    id.includes('groq') ||
    id.includes('gpt-oss') ||
    id.includes('qwen') ||
    id.includes('mixtral') ||
    id.includes('gemma') ||
    id.includes('/')
  ) {
    // Slash ids are common on both Groq and OpenRouter; prefer explicit provider when set.
    return 'groq'
  }
  return null
}

function resolveProviderAndModel(
  requestedModel?: string,
  requestedProvider?: AiProvider
): { provider: AiProvider; model: string } {
  const config = readAiConfig()
  const fromUi = requestedModel?.trim()
  // Composer sends agent names (or Auto) — route to that agent's provider defaults.
  if (fromUi === 'Auto' || !fromUi) {
    const active = getActiveAgent()
    const provider = requestedProvider || active?.provider || config.provider
    if (active && active.provider === provider && isChatCapableModel(modelForAgent(active))) {
      return { provider, model: modelForAgent(active) }
    }
    const chatAgent = listSavedAgents().find(
      (agent) => agent.provider === provider && isChatCapableModel(modelForAgent(agent))
    )
    if (chatAgent) return { provider, model: modelForAgent(chatAgent) }
    return { provider, model: getDefaultModelForProvider(provider) }
  }
  const byName = findAgentByName(fromUi)
  if (byName) {
    return {
      provider: byName.provider,
      model: byName.model?.trim() || getDefaultModelForProvider(byName.provider)
    }
  }
  const labeled = resolveProviderFromSavedAgents(fromUi)
  if (labeled) {
    return { provider: labeled, model: getDefaultModelForProvider(labeled) }
  }
  if (fromUi && UI_MODEL_MAP[fromUi]) {
    return UI_MODEL_MAP[fromUi]
  }
  if (fromUi?.startsWith('gemini-') || fromUi?.startsWith('models/gemini')) {
    return { provider: 'google', model: fromUi.replace(/^models\//, '') }
  }
  if (
    fromUi?.includes('muse-ember') ||
    fromUi?.includes('prime-intellect') ||
    fromUi?.includes('langchain/raven') ||
    fromUi?.includes('scaledown/toolcall') ||
    fromUi?.includes('recursive/flint') ||
    fromUi?.includes('flint-latest') ||
    fromUi?.includes('lingdt-decision') ||
    fromUi?.includes('lfm-3-1.7b')
  ) {
    return { provider: requestedProvider || 'openrouter', model: normalizeOpenRouterModel(fromUi) }
  }
  if (fromUi?.includes('glm-5.3-flash') || fromUi?.includes('glm-5-3-flash') || fromUi === 'GLM-5.3-Flash') {
    return { provider: requestedProvider || 'nvidia', model: GLM_FLASH_MODEL }
  }
  const inferred = fromUi ? inferProviderFromModelId(fromUi) : null
  if (fromUi && inferred) {
    return { provider: requestedProvider || inferred, model: fromUi }
  }
  if (fromUi && requestedProvider) {
    return { provider: requestedProvider, model: fromUi }
  }
  const provider = requestedProvider || config.provider
  const model = fromUi || config.model || getDefaultModel()
  return { provider, model }
}

function isTokenLimitError(message: string): boolean {
  return /token|context[_ ]length|context window|maximum context|max(?:imum)? tokens|rate[\s-]?limit|too many requests|\b429\b|quota|tokens per|\btpm\b|request too large|payload too large/i.test(
    message
  )
}

function modelForAgent(agent: { provider: AiProvider; model?: string }): string {
  return agent.model?.trim() || getDefaultModelForProvider(agent.provider)
}

function agentDisabled(id: string): boolean {
  return getPrefs().disabledAgents.includes(id)
}

function configuredAgentAttempts(
  preferredProvider?: AiProvider,
  chatOnly = true
): Array<{
  id: string
  name: string
  provider: AiProvider
  model: string
  apiKey: string
}> {
  const next: Array<{
    id: string
    name: string
    provider: AiProvider
    model: string
    apiKey: string
  }> = []
  const agents = listSavedAgents().filter((agent) => !agentDisabled(agent.id))
  const ordered = preferredProvider
    ? [
        ...agents.filter((agent) => agent.provider === preferredProvider),
        ...agents.filter((agent) => agent.provider !== preferredProvider)
      ]
    : agents
  for (const agent of ordered) {
    if (chatOnly && !isChatCapableModel(modelForAgent(agent))) continue
    const model = modelForAgent(agent)
    const apiKey = getApiKeyForAgent(agent)
    if (!apiKey) continue
    try {
      assertKeyMatchesProvider(agent.provider, apiKey)
    } catch {
      continue
    }
    next.push({
      id: agent.id,
      name: agent.name,
      provider: agent.provider,
      model,
      apiKey
    })
  }
  return next
}

function agentsAfterTokenLimit(
  current: AiProvider,
  currentModel: string,
  currentAgentId?: string | null
): Array<{
  id: string
  name: string
  provider: AiProvider
  model: string
  apiKey: string
}> {
  return configuredAgentAttempts().filter((agent) => {
    if (currentAgentId && agent.id === currentAgentId) return false
    return !(agent.provider === current && agent.model === currentModel)
  })
}

function specialistAttempt(model: string): {
  id: string
  name: string
  provider: AiProvider
  model: string
  apiKey: string
} | null {
  return (
    configuredAgentAttempts(undefined, false).find((agent) => agent.model === model) ?? null
  )
}

async function replyFromChatAgent(
  messages: Array<{ role: 'user' | 'assistant' | 'system'; content: string }>,
  workspaceRoot?: string
): Promise<Awaited<ReturnType<typeof askAI>>> {
  const chat = configuredAgentAttempts()[0]
  if (!chat) {
    return { text: messages[messages.length - 1]?.content || '' }
  }
  return askAI(messages, {
    provider: chat.provider,
    model: chat.model,
    apiKey: chat.apiKey,
    ...(workspaceRoot ? { workspaceRoot } : {})
  })
}

async function handleAsk(
  event: IpcMainInvokeEvent,
  payload: AiAskPayload,
  approvedPath = ''
): Promise<AiAskResult> {
  const win = BrowserWindow.fromWebContents(event.sender)
  if (!win) return { ok: false, error: 'No window' }
  if (usageLimitReached()) {
    return {
      ok: false,
      error: `Monthly limit of ${getPrefs().monthlyLimit} requests reached. Change it in Settings > Plan & Usage.`
    }
  }
  const startedAt = Date.now()
  lastUsedModel = ''
  const result = await runAsk(win, payload, approvedPath)
  const tools = takeTrace()
  const waiting = result.ok && result.approval
  if (lastUsedModel && !waiting && !(!result.ok && result.error === 'Stopped.')) {
    recordUsage(lastUsedModel, result.ok, Date.now() - startedAt)
  }
  return result.ok && tools.length ? { ...result, tools } : result
}

let lastUsedModel = ''

export function registerAiIpc(): void {
  ipcMain.handle('ai:abort', (): { ok: boolean } => {
    abortTask()
    cancelApprovals()
    return { ok: true }
  })
  ipcMain.handle(
    'settings:answer-tool-approval',
    (_event, payload: { id?: string; decision?: ToolApprovalDecision }): boolean =>
      answerApproval(payload?.id ?? '', payload?.decision ?? 'deny')
  )
  console.log('Task approval gate ready')
  ipcMain.handle(
    'ai:apply-write',
    async (
      _event,
      payload: { workspaceRoot?: string; path?: string; content?: string }
    ): Promise<{ ok: true } | { ok: false; error: string }> => {
      const workspaceRoot = payload?.workspaceRoot?.trim() || payload?.path?.trim() || ''
      const target = payload?.path?.trim() ?? ''
      if (!workspaceRoot || !target || typeof payload?.content !== 'string') {
        return { ok: false, error: 'Write ke liye folder aur path chahiye.' }
      }
      try {
        await applyApprovedWrite(workspaceRoot, target, payload.content)
        return { ok: true }
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
      }
    }
  )

  ipcMain.handle('ai:clear-history', (event): { ok: boolean } => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (win) clearHistory(win.id)
    return { ok: true }
  })

  ipcMain.handle('ai:list-models', async () => listConfiguredProviderModels())

  ipcMain.handle(
    'ai:stt',
    async (
      _event,
      payload: { audioBase64?: string; format?: string; language?: string }
    ): Promise<SttResult> => {
      const audioBase64 = typeof payload?.audioBase64 === 'string' ? payload.audioBase64 : ''
      const format = typeof payload?.format === 'string' ? payload.format : 'webm'
      const language = typeof payload?.language === 'string' ? payload.language : undefined
      const started = Date.now()
      const localKeys = elevenLabsSttKeys(getVoiceApiKey(), getElevenLabsFileKey())
      const useTeamVoice = localKeys.length === 0 && teamApiConfigured()
      if (useTeamVoice) await refreshTeamApi()
      const result = await Promise.race([
        useTeamVoice
          ? teamVoiceRequest<SttResult>('/v1/voice/stt', {
              audioBase64,
              format,
              language: language && language !== 'Auto' ? language : getPrefs().voiceLanguage
            }).then((team) => {
              if (!team.ok) return team
              return { ...team, text: romanizeSpeechText(team.text) }
            }).catch((error: unknown) => ({
              ok: false as const,
              error: error instanceof Error ? error.message : 'Team STT failed'
            }))
          : transcribeSpeech({
              audioBase64,
              format,
              language: language && language !== 'Auto' ? language : getPrefs().voiceLanguage,
              elevenLabsKeys: localKeys
            }),
        new Promise<SttResult>((resolve) => {
          setTimeout(() => resolve({ ok: false, error: 'STT timeout' }), useTeamVoice ? 60000 : 15000)
        })
      ])
      console.log(`STT ${result.ok ? 'ready' : 'failed'}: ${Date.now() - started}ms`)
      return result
    }
  )

  ipcMain.handle('ai:stt-status', (): {
    ok: true
    hasGroqKey: boolean
    hasOpenRouterKey: boolean
    hasVoiceKey: boolean
    preferredBackend: 'elevenlabs' | null
  } => {
    const keys = elevenLabsSttKeys(getVoiceApiKey(), getElevenLabsFileKey())
    const teamVoice = keys.length === 0 && teamVoiceReady()
    return {
      ok: true,
      hasGroqKey: Boolean(getProviderApiKey('groq')),
      hasOpenRouterKey: Boolean(getProviderApiKey('openrouter')),
      hasVoiceKey: keys.length > 0 || teamVoice,
      preferredBackend: keys.length || teamVoice ? 'elevenlabs' : null
    }
  })

  ipcMain.handle(
    'ai:tts',
    async (
      _event,
      payload: { text?: string; voice?: string }
    ): Promise<TtsResult> => {
      const text = speechTextFromReply(typeof payload?.text === 'string' ? payload.text : '')
      if (!text) return { ok: false, error: 'Empty text for TTS' }
      const voiceCfg = getVoiceSettings()
      if (voiceCfg.enabled === false || !getPrefs().voiceChat) {
        return { ok: false, error: 'Voice replies are disabled in settings' }
      }
      const keys = elevenLabsKeyCandidates(getVoiceApiKey(), getElevenLabsFileKey())
      const voice =
        typeof payload?.voice === 'string' && payload.voice.trim()
          ? payload.voice
          : voiceCfg.voiceId
      const model = voiceCfg.model?.trim() || ELEVENLABS_VOICE_MODEL
      if (!keys.length && teamApiConfigured()) {
        await refreshTeamApi()
        if (teamVoiceReady()) {
          try {
            const spoken = await teamVoiceRequest<TtsResult>('/v1/voice/tts', { text, voice, model })
            if (spoken.ok) console.log(`TTS ready: ${text.length} chars, ${spoken.bytes} bytes`)
            return spoken
          } catch (error) {
            return { ok: false, error: error instanceof Error ? error.message : 'Team TTS failed' }
          }
        }
      }
      let lastError = keys.length ? 'ElevenLabs voice failed' : 'ElevenLabs API key not set'
      for (const apiKey of keys) {
        const spoken = await synthesizeElevenLabs({
          text,
          apiKey,
          voice,
          model
        })
        if (spoken.ok) {
          console.log(`TTS ready: ${text.length} chars, ${spoken.bytes} bytes`)
          return spoken
        }
        lastError = spoken.error
      }
      return { ok: false, error: lastError }
    }
  )

  ipcMain.handle(
    'ai:sts',
    async (
      _event,
      payload: { audioBase64?: string; format?: string; voice?: string }
    ): Promise<TtsResult> => {
      const audioBase64 = typeof payload?.audioBase64 === 'string' ? payload.audioBase64 : ''
      const format = typeof payload?.format === 'string' ? payload.format : 'webm'
      const voiceCfg = getVoiceSettings()
      const keys = elevenLabsKeyCandidates(getVoiceApiKey(), getElevenLabsFileKey())
      const voice =
        typeof payload?.voice === 'string' && payload.voice.trim()
          ? payload.voice
          : voiceCfg.voiceId
      let lastError = keys.length ? 'ElevenLabs speech to speech failed' : 'ElevenLabs API key not set'
      for (const apiKey of keys) {
        const converted = await convertElevenLabsSpeech({
          audioBase64,
          format,
          apiKey,
          voice
        })
        if (converted.ok) return converted
        lastError = converted.error
      }
      return { ok: false, error: lastError }
    }
  )

  ipcMain.handle('ai:tts-status', (): {
    ok: true
    enabled: boolean
    hasVoiceKey: boolean
    hasFallbackOpenRouterKey: boolean
    providerLabel: string
    model: string
    voiceId: string
  } => {
    const voice = getVoiceSettings()
    return {
      ok: true,
      enabled: voice.enabled !== false,
      hasVoiceKey:
        elevenLabsKeyCandidates(getVoiceApiKey(), getElevenLabsFileKey()).length > 0 || teamVoiceReady(),
      hasFallbackOpenRouterKey: false,
      providerLabel: ELEVENLABS_VOICE_PROVIDER_LABEL,
      model: voice.model?.trim() || ELEVENLABS_VOICE_MODEL,
      voiceId: voice.voiceId
    }
  })

  ipcMain.handle('ai:ask', async (event, payload: AiAskPayload): Promise<AiAskResult> => {
    return handleAsk(event, payload)
  })

  ipcMain.handle(
    'ai:download-project',
    async (
      event,
      payload: { zipPath?: string; folderName?: string }
    ): Promise<{ ok: true; path: string } | { ok: false; error: string }> => {
      const zipPath = payload?.zipPath?.trim() || ''
      if (!isAllowedProjectZip(zipPath)) return { ok: false, error: 'Download file nahi mili.' }
      const win = BrowserWindow.fromWebContents(event.sender)
      const suggested = `${payload?.folderName?.trim() || 'project'}.zip`
      const result = win
        ? await dialog.showSaveDialog(win, {
            defaultPath: suggested,
            filters: [{ name: 'Zip', extensions: ['zip'] }]
          })
        : await dialog.showSaveDialog({
            defaultPath: suggested,
            filters: [{ name: 'Zip', extensions: ['zip'] }]
          })
      if (result.canceled || !result.filePath) return { ok: false, error: 'Download cancel ho gaya.' }
      await copyFile(zipPath, result.filePath)
      return { ok: true, path: result.filePath }
    }
  )

  ipcMain.handle(
    'ai:approve-task',
    async (event, payload: { id?: string }): Promise<AiAskResult> => {
      const win = BrowserWindow.fromWebContents(event.sender)
      if (!win) return { ok: false, error: 'No window' }
      const pending = takePendingTask(win.id, payload?.id)
      if (!pending) return { ok: false, error: 'Approval expire ho gayi. Task dubara bolo.' }
      return handleAsk(event, pending.payload, pending.path)
    }
  )

  ipcMain.handle('ai:reject-task', (event, payload: { id?: string }): AiAskResult => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return { ok: false, error: 'No window' }
    const pending = takePendingTask(win.id, payload?.id)
    if (!pending) return { ok: true, text: 'Koi pending task nahi hai.' }
    return { ok: true, text: 'Task cancel kar diya. Koi change nahi hua.' }
  })
}

async function runAsk(
  win: BrowserWindow,
  payload: AiAskPayload,
  approvedPath = ''
): Promise<AiAskResult> {
    const question = typeof payload?.question === 'string' ? payload.question.trim() : ''
    if (!question) return { ok: false, error: 'Empty question' }
    beginTask()
    await refreshTeamApi()
    const prefs = getPrefs()
    beginPolicyTask(
      payload.workspaceRoot?.trim() || ownCodebaseRoot(),
      (request) => {
        if (win.isDestroyed()) answerApproval(request.id, 'deny')
        else win.webContents.send('settings:tool-approval', request)
      },
      (id) => {
        if (!win.isDestroyed()) win.webContents.send('settings:tool-approval-done', { id })
      }
    )
    ensureBuiltinAgents()
    const preview = resolveProviderAndModel(payload.model, payload.provider)
    const judgeOnly = isRavenModel(preview.model) || isDecisionModel(preview.model)

    if (!approvedPath && !judgeOnly) {
      const pending = getPendingTask(win.id)
      if (pending && isRejectReply(question)) {
        clearPendingTask(win.id)
        const text = 'Task cancel kar diya. Koi change nahi hua.'
        appendTurn(win.id, { role: 'user', content: question }, { role: 'assistant', content: text })
        return { ok: true, text }
      }
      if (pending && isApproveReply(question)) {
        takePendingTask(win.id, pending.id)
        return runAsk(win, pending.payload, pending.path)
      }
      if (needsApproval(question) && !isProjectCreateRequest(question) && !isProjectShowRequest(question)) {
        const folderCreate = isFolderCreateRequest(question)
        const task = resolveTaskFolder(question)
        if (folderCreate && task && 'choices' in task) {
          const text = `Several folders match. Ask the user which path to use:\n${task.choices.join('\n')}`
          return { ok: true, text }
        }
        const path = (task && 'dir' in task ? task.dir : '') || payload.workspaceRoot?.trim() || ''
        if (!path && folderCreate) {
          return { ok: true, text: 'Pehle path batao, jaise Desktop ya koi full folder path. Uske baad approval lunga.' }
        }
        if (path && prefs.runMode !== 'ask') {
          approvedPath = path
        } else if (path) {
          const id = `task-${Date.now()}`
          savePendingTask(win.id, { id, path, payload: { ...payload, question } })
          const text = approvalText(question, path)
          appendTurn(win.id, { role: 'user', content: question }, { role: 'assistant', content: text })
          return { ok: true, text, approval: { id, path, summary: question } }
        }
      }
    }

    ensureBuiltinAgents()
    let { provider, model } = resolveProviderAndModel(payload.model, payload.provider)
    // Prefer explicit UI provider when the model string is Auto / agent label.
    if (payload.provider && (payload.model === 'Auto' || !payload.model?.trim())) {
      provider = payload.provider
      const active = getActiveAgent()
      model =
        active && active.provider === provider && isChatCapableModel(modelForAgent(active))
          ? modelForAgent(active)
          : getDefaultModelForProvider(provider)
    }

    const namedAgent =
      (payload.model && payload.model !== 'Auto' ? findAgentByName(payload.model) : null) ||
      getActiveAgent()
    let apiKey =
      namedAgent && namedAgent.provider === provider
        ? getApiKeyForAgent(namedAgent)
        : getProviderApiKey(provider)
    // If OpenRouter/Groq was selected but the matching key was mis-filed under another slot, find it.
    if (!apiKey) {
      for (const other of ['groq', 'google', 'openrouter', 'nvidia'] as const) {
        if (other === provider) continue
        const candidate = getProviderApiKey(other)
        if (candidate && detectKeyKind(candidate) === provider) {
          apiKey = candidate
          setProviderApiKey(provider, candidate)
          break
        }
      }
    }
    // Mis-filed keys (e.g. sk-or-… saved under Google because agent was named "meta"):
    // never send them to Gemini — migrate + coerce to the key's real provider.
    if (apiKey && apiKey !== TEAM_KEY) {
      const coerced = coerceProviderForKey(provider, apiKey)
      if (coerced.rebound) {
        const from = coerced.from
        provider = coerced.provider
        model = getDefaultModelForProvider(provider)
        setProviderApiKey(provider, apiKey)
        if (from) {
          // Move the active named agent onto the key's real provider — never wipe siblings.
          const active = getActiveAgent()
          if (active && active.provider === from) {
            upsertSavedAgent({ id: active.id, name: active.name, provider })
          }
          clearProviderApiKey(from)
        }
      }
    }
    if (!apiKey) {
      return {
        ok: false,
        error: teamApiConfigured()
          ? `${providerDisplayName(provider)} agent is not ready on the team server.`
          : `${providerDisplayName(provider)} API key not set. Use Add API key on the home chat block, pick the ${providerDisplayName(provider)} tab, paste in-app, then Save.`
      }
    }
    try {
      if (apiKey !== TEAM_KEY) assertKeyMatchesProvider(provider, apiKey)
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }

    const wantsAuto = payload.model === 'Auto' || !payload.model?.trim()
    const activeAgent = getActiveAgent()
    const chosen = wantsAuto
      ? activeAgent?.provider === provider
        ? activeAgent
        : listSavedAgents().find((agent) => agent.provider === provider && modelForAgent(agent) === model)
      : findAgentByName(payload.model ?? '')
    if (chosen && chosen.provider === provider && agentDisabled(chosen.id)) {
      const replacement = configuredAgentAttempts(provider)[0]
      if (!replacement) {
        return { ok: false, error: 'All available models are turned off. Enable one in Settings > Models.' }
      }
      provider = replacement.provider
      model = replacement.model
      apiKey = replacement.apiKey
    }
    lastUsedModel = chosen && !agentDisabled(chosen.id) && modelForAgent(chosen) === model ? chosen.name : model

    // Persist last choice so Home/Agents stay in sync.
    writeAiConfig({ provider, model })

    let file = payload.file ?? null
    if (file && isSecretFileName(file.name)) file = null
    if (file?.path && readBlockReason(file.path)) file = null

    const plainTalk = isPlainTalk(question)
    const chatCode = !file && isChatCodeRequest(question)
    const folderCreate = isFolderCreateRequest(question)
    const projectCreate = isProjectCreateRequest(question)
    const projectShow = isProjectShowRequest(question)
    const task = plainTalk || chatCode ? null : resolveTaskFolder(question)
    const taskDir = (task && 'dir' in task ? task.dir : '') || approvedPath
    const knownPath = Boolean(taskDir || payload.workspaceRoot?.trim())
    const chatWithoutPath = !file && !folderCreate && !projectCreate && !projectShow && !knownPath
    const chatOnly = plainTalk || chatCode || chatWithoutPath
    const taskChoices = !chatOnly && task && 'choices' in task ? task.choices : []
    const ownRoot = ownCodebaseRoot()
    const outsideProject = Boolean(taskDir) && !taskDir.toLowerCase().startsWith(ownRoot.toLowerCase())
    const codebaseRoot = taskDir || payload.workspaceRoot?.trim() || ownRoot
    // With a workspace open, keep it as the boundary for Read Access.
    setPolicyRoot(codebaseRoot, payload.workspaceRoot?.trim() || '')
    const removed = chatOnly ? '' : await tryDeleteFromRequest(question, taskDir || undefined)
    // Outside the workspace, protected creates go through tools so they can ask first.
    const created =
      chatOnly || removed
        ? ''
        : tryCreateFromRequest(
            question,
            taskDir || undefined,
            (dir) => !prefs.externalFileProtection || isInside(payload.workspaceRoot?.trim() || '', dir)
          )
    const placeRead = chatOnly || removed || created ? '' : attachPlaceRead(question, taskDir || undefined)
    const named = chatOnly || placeRead ? '' : attachNamedPcFiles(question, codebaseRoot)
    const codebase =
      !prefs.codebaseContext || chatOnly || removed || created || placeRead || outsideProject
        ? ''
        : await attachOwnCodebase(question)
    const codingTask = !chatOnly && isCodingTask(question)
    const workFolder = taskDir || payload.workspaceRoot?.trim() || ''
    const taskNote = plainTalk
      ? 'The user is talking normally. Reply in the conversation only. Do not mention files, folders, search results, or the codebase.\n\n'
      : chatCode
        ? 'The user asked for code in chat. Write the complete code in the reply, in the language they asked for. Do not ask for a folder path. Do not create or save a file unless they asked to save or create a file.\n\n'
        : chatWithoutPath
          ? 'Reply in the conversation only. Do not ask for a folder path, folder name, save location, or where to put files. If they asked for code or a project, write the answer in the chat. Ask for a path only when they asked to create a folder.\n\n'
          : taskChoices.length
            ? `Several folders match. Ask the user which path to use:\n${taskChoices.join('\n')}\n\n`
            : workFolder
              ? `Task folder: ${workFolder}\nThe user approved this task. Do the file work on this path. It may be Desktop or any other folder on this PC, including outside the VOXDEV project and outside the opened inventory folder.\nUse file tools and run_command. Keep going until the coding task is done. Do not stop after one folder, one file, or one command.\n\n`
              : folderCreate
                ? 'The user asked to create a folder and named no path. Ask which folder path to use.\n\n'
                : 'Reply in the conversation. Do not ask for a folder path, folder name, or save location.\n\n'
    const prompt = `${taskNote}${removed ? `${removed}\n\n` : ''}${created ? `${created}\n\n` : ''}${placeRead}${codebase}${named}${buildUserPrompt(question, file ? { name: file.name, content: file.content } : null)}`
    if (projectCreate) {
      const parent = approvedPath || taskDir || payload.workspaceRoot?.trim() || placeFolder(question) || downloadsFolder()
      try {
        await approveWrite(payload.workspaceRoot?.trim() || '', parent)
        const built = await createNamedProject({
          parent,
          question,
          provider,
          model,
          apiKey
        })
        if (!win.isDestroyed()) {
          appendTurn(win.id, { role: 'user', content: question }, { role: 'assistant', content: built.text })
        }
        return { ok: true, text: built.text, download: built.download, preview: built.preview, code: built.code }
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
      }
    }
    if (projectShow) {
      const last = lastCreatedProject()
      if (!last) return { ok: true, text: 'Pehle project banao, phir chat mein dikhata hoon.' }
      try {
        const preview = await startProjectPreview(last.folder, last.folderName)
        const text = `Project folder: \`${last.folderName}\``
        if (!win.isDestroyed()) {
          appendTurn(win.id, { role: 'user', content: question }, { role: 'assistant', content: text })
        }
        return { ok: true, text, download: last.download, preview, code: last.code }
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
      }
    }
    const history = getHistory(win.id)
    const active = getActiveAgent()
    const fromName =
      active && active.provider === provider ? active.name : providerDisplayName(provider)
    const autoMode = payload.model === 'Auto' || !payload.model?.trim()
    const attempts: Array<{
      provider: AiProvider
      model: string
      apiKey: string
      agent: { id: string; name: string; provider: AiProvider } | null
    }> = []
    if (autoMode) {
      const preferred = codingTask
        ? configuredAgentAttempts(undefined, false).find(
            (agent) =>
              agent.id === prefs.codingModel &&
              (isChatCapableModel(agent.model) || isToolcallModel(agent.model))
          )
        : undefined
      if (preferred) {
        attempts.push({
          provider: preferred.provider,
          model: preferred.model,
          apiKey: preferred.apiKey,
          agent: { id: preferred.id, name: preferred.name, provider: preferred.provider }
        })
      } else if (codingTask) {
        for (const toolModel of [TOOLCALL_FAST_MODEL, TOOLCALL_MODEL]) {
          const toolcall = specialistAttempt(toolModel)
          if (!toolcall) continue
          attempts.push({
            provider: toolcall.provider,
            model: toolcall.model,
            apiKey: toolcall.apiKey,
            agent: { id: toolcall.id, name: toolcall.name, provider: toolcall.provider }
          })
        }
        for (const codingModel of [FLINT_11_MODEL, FLINT_LATEST_MODEL, LFM3_MODEL]) {
          const flint = configuredAgentAttempts().find((agent) => agent.model === codingModel)
          if (!flint) continue
          attempts.push({
            provider: flint.provider,
            model: flint.model,
            apiKey: flint.apiKey,
            agent: { id: flint.id, name: flint.name, provider: flint.provider }
          })
        }
      }
      if (
        isChatCapableModel(model) &&
        !attempts.some((attempt) => attempt.provider === provider && attempt.model === model)
      ) {
        attempts.push({
          provider,
          model,
          apiKey,
          agent: active && active.provider === provider ? active : null
        })
      }
      for (const agent of configuredAgentAttempts(provider)) {
        if (attempts.some((attempt) => attempt.provider === agent.provider && attempt.model === agent.model)) {
          continue
        }
        attempts.push({
          provider: agent.provider,
          model: agent.model,
          apiKey: agent.apiKey,
          agent: { id: agent.id, name: agent.name, provider: agent.provider }
        })
      }
    } else if (isRavenModel(model) || isDecisionModel(model)) {
      attempts.push({
        provider,
        model,
        apiKey,
        agent: active && active.provider === provider ? active : null
      })
    } else {
      attempts.push({
        provider,
        model,
        apiKey,
        agent: active && active.provider === provider ? active : null
      })
      for (const agent of agentsAfterTokenLimit(provider, model, active?.id)) {
        attempts.push({
          provider: agent.provider,
          model: agent.model,
          apiKey: agent.apiKey,
          agent: { id: agent.id, name: agent.name, provider: agent.provider }
        })
      }
    }
    if (!attempts.length) {
      return { ok: false, error: 'No chat agent is ready. Add a chat API key, then try Auto again.' }
    }
    if (!prefs.modelFallback) attempts.splice(1)

    let reply: Awaited<ReturnType<typeof askAI>> | null = null
    let switchedTo: { id: string; name: string; provider: AiProvider } | null = null
    let lastError = 'Token limit exceeded.'
    for (let index = 0; index < attempts.length; index++) {
      const attempt = attempts[index]
      lastUsedModel =
        listSavedAgents().find(
          (agent) => agent.provider === attempt.provider && modelForAgent(agent) === attempt.model
        )?.name ?? attempt.model
      try {
        const turn = [...history, { role: 'user' as const, content: prompt }]
        if (isRavenModel(attempt.model)) {
          reply = await evaluateWithRaven({
            apiKey: attempt.apiKey,
            messages: [...history, { role: 'user', content: question }],
            model: attempt.model
          })
        } else if (isDecisionModel(attempt.model)) {
          reply = await evaluateWithLingdt({
            apiKey: attempt.apiKey,
            messages: [...history, { role: 'user', content: question }],
            fileText: file ? `${file.name}\n${file.content}` : undefined,
            model: attempt.model
          })
        } else if (isToolcallModel(attempt.model) && !chatOnly) {
          const routed = await runToolcallAgent({
            apiKey: attempt.apiKey,
            messages: turn,
            workspaceRoot: codebaseRoot,
            model: attempt.model
          })
          if (routed.writeProposal) {
            reply = routed
          } else {
            const notes = routed.notes.length ? routed.notes.join('\n\n') : 'No tool was needed.'
            reply = await replyFromChatAgent(
              [
                ...history,
                { role: 'user', content: prompt },
                { role: 'assistant', content: `Tool results:\n${notes}` },
                {
                  role: 'user',
                  content: 'Write the final reply to the user from these tool results. Do not call tools.'
                }
              ],
              undefined
            )
          }
        } else {
          reply = await askAI(turn, {
            provider: attempt.provider,
            model: attempt.model,
            apiKey: attempt.apiKey,
            ...(chatOnly ? {} : { workspaceRoot: codebaseRoot })
          })
        }
        if (index > 0 && attempt.agent) {
          switchedTo = attempt.agent
          writeAiConfig({
            provider: attempt.provider,
            model: 'Auto',
            activeAgentId: attempt.agent.id
          })
        }
        break
      } catch (error) {
        lastError = error instanceof Error ? error.message : String(error)
        if (isTaskAborted()) return { ok: false, error: 'Stopped.' }
        const specialistFailed = autoMode && isToolcallModel(attempt.model)
        const canSwitch =
          (isTokenLimitError(lastError) || specialistFailed) && index < attempts.length - 1
        if (!canSwitch) return { ok: false, error: lastError }
      }
    }
    if (!reply) return { ok: false, error: lastError }

    if (!folderCreate && reply.text && asksForPath(reply.text)) {
      for (let pass = 0; pass < 2 && reply.text && asksForPath(reply.text); pass++) {
        try {
          const retry = await askAI(
            [
              ...history,
              { role: 'user', content: prompt },
              { role: 'assistant', content: reply.text },
              {
                role: 'user',
                content:
                  'Do not ask for a path, folder name, project name, or save location. Do not ask any question. Answer the original request in the chat now.'
              }
            ],
            { provider, model, apiKey }
          )
          if (retry.text?.trim()) reply = retry
        } catch {
          break
        }
      }
      if (reply.text && asksForPath(reply.text)) {
        const cleaned = dropPathAsks(reply.text)
        reply = {
          ...reply,
          text: cleaned || 'Yeh jawab chat mein hai. Path ki zaroorat nahi hai.'
        }
      }
    }

    try {
      if (!win.isDestroyed()) {
        appendTurn(
          win.id,
          { role: 'user', content: question },
          { role: 'assistant', content: reply.text || 'I proposed a file edit.' }
        )
      }

      const switched = switchedTo
        ? { switchedFrom: { name: fromName, provider }, switchedTo }
        : {}

      const autoWriteRoot = taskDir || (prefs.autoApplyEdits ? codebaseRoot : '')
      if (reply.writeProposal && autoWriteRoot) {
        const planned = reply.writeProposal
        const inside = taskDir
          ? planned.path.toLowerCase().startsWith(autoWriteRoot.toLowerCase())
          : isInside(autoWriteRoot, planned.path)
        if (inside) {
          try {
            await applyApprovedWrite(autoWriteRoot, planned.path, planned.content)
            reply = {
              ...reply,
              text: [reply.text, `File likh di gayi: ${planned.path}`].filter(Boolean).join('\n\n'),
              writeProposal: undefined
            }
          } catch {
            // Keep the proposal so the user can still approve it in the IDE.
          }
        }
      }

      if (reply.writeProposal) {
        const planned = reply.writeProposal
        return {
          ok: true,
          text: reply.text || 'Yeh file change approval ka wait kar raha hai.',
          proposal: {
            id: `edit-${Date.now()}`,
            fileName: basename(planned.path),
            filePath: planned.path,
            originalContent: planned.original,
            proposedContent: planned.content,
            version: planned.original ? 1 : undefined,
            diffPreview: previewDiff(planned.original, planned.content)
          },
          ...switched
        }
      }

      if (reply.newContent === undefined) return { ok: true, text: reply.text || '', ...switched }

      if (!file) {
        return {
          ok: true,
          text: [reply.text, 'Edit ke liye pehle koi file kholo.'].filter(Boolean).join('\n\n'),
          ...switched
        }
      }

      const newContent = formatAgentEdit(file.path || file.name, reply.newContent)
      const proposal = createProposedEdit({
        fileName: file.name,
        filePath: file.path,
        originalContent: file.content,
        proposedContent: newContent,
        version: file.version
      })

      return {
        ok: true,
        text: reply.text || 'I proposed a file edit.',
        proposal: { ...proposal, diffPreview: previewDiff(file.content, newContent) },
        ...switched
      }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
}
