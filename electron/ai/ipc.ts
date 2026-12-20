import { BrowserWindow, ipcMain } from 'electron'
import { realpath, stat } from 'fs/promises'
import {
  DEFAULT_GEMINI_MODEL,
  DEFAULT_GROQ_MODEL,
  DEFAULT_OPENROUTER_MODEL,
  normalizeOpenRouterModel,
  getDefaultModelForProvider,
  type AiProvider,
  type Reply
} from './askAI'
import { listConfiguredProviderModels } from './listModels'
import { appendTurn, clearHistory, getHistory } from './history'
import { buildUserPrompt, createProposedEdit, isSecretFileName, previewDiff } from './edits'
import {
  clearProviderApiKey,
  getActiveAgent,
  getDeepgramApiKey,
  getDefaultModel,
  getProviderApiKey,
  getPreferredProjectRoot,
  getElevenLabsTtsKey,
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
import { fallbackModelForAgent, pinSavedAgent } from './agentModels'
import {
  autoRouteLabel,
  buildAutoChain,
  classifyTask,
  isLimitError,
  runWithContextHandoff,
  type AutoAgent
} from './autoRouter'
import {
  ELEVENLABS_VOICE_MODEL,
  ELEVENLABS_VOICE_PROVIDER_LABEL,
  synthesizeElevenLabs,
  type TtsResult
} from './tts'
import { resolveElevenLabsModel } from './elevenlabsEnv'
import { transcribeSpeech, type SttResult } from './stt'
import { runFileAgent } from './tools/agentLoop'
import { applyPendingFileAction, type FileAction } from './tools/pending'
import {
  advanceFollowJob,
  clearFollowJob,
  followJobForAction,
  followStepLimitReached,
  rememberFollowJob
} from './tools/followJob'
import {
  assertKeyMatchesProvider,
  coerceProviderForKey,
  detectKeyKind,
  providerDisplayName
} from '../ai-settings/keyFingerprint'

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
      fileAction?: FileAction
      switchedFrom?: { name: string; provider: AiProvider }
      switchedTo?: { id: string; name: string; provider: AiProvider }
      autoRoute?: string
      autoAgent?: { id: string; name: string; provider: AiProvider; model: string }
    }
  | { ok: false; error: string }

const UI_MODEL_MAP: Record<string, { provider: AiProvider; model: string }> = {
  Auto: { provider: 'groq', model: DEFAULT_GROQ_MODEL },
  Groq: { provider: 'groq', model: DEFAULT_GROQ_MODEL },
  Google: { provider: 'google', model: DEFAULT_GEMINI_MODEL },
  OpenRouter: { provider: 'openrouter', model: DEFAULT_OPENROUTER_MODEL },
  'GPT OSS 120B': { provider: 'groq', model: DEFAULT_GROQ_MODEL },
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
  'meta/muse-ember-1.1:free': { provider: 'openrouter', model: DEFAULT_OPENROUTER_MODEL },
  'meta/muse-ember': { provider: 'openrouter', model: DEFAULT_OPENROUTER_MODEL }
}

function inferProviderFromModelId(modelId: string): AiProvider | null {
  const id = modelId.trim().toLowerCase()
  if (!id) return null
  if (id.startsWith('gemini') || id.startsWith('models/gemini')) return 'google'
  if (id.includes('muse-ember') || id.includes('openrouter')) return 'openrouter'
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
    return { provider, model: getDefaultModelForProvider(provider) }
  }
  const byName = findAgentByName(fromUi)
  if (byName) {
    const pinned = pinSavedAgent(byName)
    return { provider: pinned.provider, model: pinned.model || getDefaultModelForProvider(pinned.provider) }
  }
  const labeled = resolveProviderFromSavedAgents(fromUi)
  if (labeled) {
    return { provider: labeled, model: getDefaultModelForProvider(labeled) }
  }
  if (fromUi && UI_MODEL_MAP[fromUi]) {
    const mapped = UI_MODEL_MAP[fromUi]
    if (requestedProvider) {
      return {
        provider: requestedProvider,
        model: getDefaultModelForProvider(requestedProvider)
      }
    }
    return mapped
  }
  if (fromUi?.startsWith('gemini-') || fromUi?.startsWith('models/gemini')) {
    return { provider: 'google', model: fromUi.replace(/^models\//, '') }
  }
  if (fromUi?.includes('muse-ember')) {
    return { provider: requestedProvider || 'openrouter', model: normalizeOpenRouterModel(fromUi) }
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
  return isLimitError(message)
}

function keyedSavedAgents(): AutoAgent[] {
  const next: AutoAgent[] = []
  for (const agent of listSavedAgents()) {
    const apiKey = getProviderApiKey(agent.provider)
    if (!apiKey) continue
    try {
      assertKeyMatchesProvider(agent.provider, apiKey)
    } catch {
      continue
    }
    next.push({ ...pinSavedAgent(agent), apiKey })
  }
  return next
}

function agentsAfterTokenLimit(currentId: string | null, current: AiProvider): AutoAgent[] {
  return keyedSavedAgents().filter((agent) => agent.id !== currentId && agent.provider !== current)
}

async function resolveAskWorkspace(requested?: string): Promise<string> {
  const candidates = [requested?.trim(), getPreferredProjectRoot(), process.cwd()].filter(
    (value): value is string => Boolean(value)
  )
  for (const candidate of candidates) {
    try {
      const info = await stat(candidate)
      if (info.isDirectory()) return await realpath(candidate)
    } catch {
      /* try the next existing folder */
    }
  }
  throw new Error('Open a workspace folder first.')
}

async function runStoredAgent(input: {
  windowId: number
  workspaceRoot: string
  messages: Array<{ role: 'user' | 'assistant' | 'system'; content: string }>
  autoMode: boolean
  provider: AiProvider
  model: string
  codingTurn: boolean
  question: string
}): Promise<Reply> {
  if (input.autoMode) {
    const kind = classifyTask(input.question)
    const chain = buildAutoChain(kind === 'chat' ? 'code' : kind, keyedSavedAgents())
    if (!chain.length) throw new Error('Auto needs at least one saved agent with a matching API key.')
    const handed = await runWithContextHandoff({
      messages: input.messages,
      chain,
      run: (attempt, messages) =>
        runFileAgent({
          provider: attempt.provider,
          model: attempt.model,
          apiKey: attempt.apiKey,
          messages,
          workspaceRoot: input.workspaceRoot,
          windowId: input.windowId,
          codingTurn: input.codingTurn,
          options: { fallbackModel: attempt.fallbackModel, allowFreeFallback: true }
        })
    })
    return handed.result
  }

  const apiKey = getProviderApiKey(input.provider)
  if (!apiKey) {
    throw new Error(
      `${providerDisplayName(input.provider)} API key not set. Use Add API key on the home chat block, pick the ${providerDisplayName(input.provider)} tab, paste in-app, then Save.`
    )
  }
  assertKeyMatchesProvider(input.provider, apiKey)
  return runFileAgent({
    provider: input.provider,
    model: input.model,
    apiKey,
    messages: input.messages,
    workspaceRoot: input.workspaceRoot,
    windowId: input.windowId,
    codingTurn: input.codingTurn
  })
}

async function continueApprovedJob(
  windowId: number,
  job: {
    workspaceRoot: string
    question: string
    codingTurn: boolean
    autoMode: boolean
    provider: AiProvider
    model: string
  },
  resultText: string
): Promise<Reply> {
  const followQuestion = [
    'The user approved the last step. It has already run.',
    `Result:\n${resultText}`,
    `Original request: ${job.question}`,
    'Continue the remaining work for that request.',
    'If the project or file job is not finished, propose only the next write, folder create, delete, or command and wait for Approve.',
    'If a project folder exists but the app files or packages are missing, scaffold or install next.',
    'If the request is already complete, say so and do not call a tool.',
    'Do not claim a new write or command already happened. Do not read or write secrets.'
  ].join('\n')
  const messages = [...getHistory(windowId), { role: 'user' as const, content: followQuestion }]
  const reply = await runStoredAgent({
    windowId,
    workspaceRoot: job.workspaceRoot,
    messages,
    autoMode: job.autoMode,
    provider: job.provider,
    model: job.model,
    codingTurn: true,
    question: job.question
  })
  appendTurn(
    windowId,
    { role: 'user', content: followQuestion },
    { role: 'assistant', content: reply.text || (reply.fileAction ? 'I proposed the next step.' : 'Done.') }
  )
  return reply
}

export function registerAiIpc(): void {
  ipcMain.handle('ai:clear-history', (event): { ok: boolean } => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (win) {
      clearHistory(win.id)
      clearFollowJob(win.id)
    }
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
      const deepgramApiKey = getDeepgramApiKey()
      const groqApiKey = getProviderApiKey('groq')
      const googleApiKey = getProviderApiKey('google')
      const openRouterApiKey = getVoiceApiKey() || getProviderApiKey('openrouter')
      return transcribeSpeech({
        audioBase64,
        format,
        language,
        deepgramApiKey,
        groqApiKey,
        googleApiKey,
        openRouterApiKey
      })
    }
  )

  ipcMain.handle('ai:stt-status', (): {
    ok: true
    hasDeepgramKey: boolean
    hasGroqKey: boolean
    hasGoogleKey: boolean
    hasOpenRouterKey: boolean
    hasVoiceKey: boolean
    preferredBackend: 'deepgram' | 'groq' | 'gemini' | 'openrouter' | null
  } => {
    const hasDeepgramKey = Boolean(getDeepgramApiKey())
    const hasGroqKey = Boolean(getProviderApiKey('groq'))
    const hasGoogleKey = Boolean(getProviderApiKey('google'))
    const hasVoiceKey = Boolean(getVoiceApiKey())
    const hasOpenRouterKey = Boolean(getProviderApiKey('openrouter'))
    const preferredBackend = hasDeepgramKey
      ? 'deepgram'
      : hasGroqKey
        ? 'groq'
        : hasGoogleKey
          ? 'gemini'
          : hasVoiceKey || hasOpenRouterKey
            ? 'openrouter'
            : null
    return {
      ok: true,
      hasDeepgramKey,
      hasGroqKey,
      hasGoogleKey,
      hasOpenRouterKey,
      hasVoiceKey,
      preferredBackend
    }
  })

  ipcMain.handle(
    'ai:tts',
    async (
      _event,
      payload: { text?: string; voice?: string }
    ): Promise<TtsResult> => {
      const text = typeof payload?.text === 'string' ? payload.text.trim() : ''
      if (!text) return { ok: false, error: 'Empty text for TTS' }
      const voiceCfg = getVoiceSettings()
      if (voiceCfg.enabled === false) {
        return { ok: false, error: 'Voice replies are disabled in settings' }
      }
      const apiKey = getElevenLabsTtsKey()
      if (!apiKey) {
        return {
          ok: false,
          error: `${ELEVENLABS_VOICE_PROVIDER_LABEL} key not set. Add it in voice settings or ELEVENLABS_API_KEY in .env.`
        }
      }
      const voice =
        typeof payload?.voice === 'string' && payload.voice.trim()
          ? payload.voice
          : voiceCfg.voiceId
      return synthesizeElevenLabs({
        text,
        apiKey,
        voice,
        model: resolveElevenLabsModel(voiceCfg.model || ELEVENLABS_VOICE_MODEL)
      })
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
      hasVoiceKey: Boolean(getElevenLabsTtsKey()),
      hasFallbackOpenRouterKey: Boolean(getProviderApiKey('openrouter')),
      providerLabel: ELEVENLABS_VOICE_PROVIDER_LABEL,
      model: resolveElevenLabsModel(voice.model || ELEVENLABS_VOICE_MODEL),
      voiceId: voice.voiceId
    }
  })

  ipcMain.handle('ai:ask', async (event, payload: AiAskPayload): Promise<AiAskResult> => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return { ok: false, error: 'No window' }

    const question = typeof payload?.question === 'string' ? payload.question.trim() : ''
    if (!question) return { ok: false, error: 'Empty question' }
    clearFollowJob(win.id)

    const autoMode = payload.model === 'Auto' || !payload.model?.trim()
    let { provider, model } = resolveProviderAndModel(payload.model, payload.provider)
    // Named agents keep their provider. Auto ignores the leftover UI provider and classifies.

    let apiKey = getProviderApiKey(provider)
    if (!autoMode) {
      // If OpenRouter/Groq was selected but the matching key was mis-filed under another slot, find it.
      if (!apiKey) {
        for (const other of ['groq', 'google', 'openrouter'] as const) {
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
      if (apiKey) {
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
          error: `${providerDisplayName(provider)} API key not set. Use Add API key on the home chat block, pick the ${providerDisplayName(provider)} tab, paste in-app, then Save.`
        }
      }
      try {
        assertKeyMatchesProvider(provider, apiKey)
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
      }
    }

    let file = payload.file ?? null
    if (file && isSecretFileName(file.name)) file = null

    const prompt = buildUserPrompt(question, file ? { name: file.name, content: file.content } : null)
    const history = getHistory(win.id)
    const startMessages = [...history, { role: 'user' as const, content: prompt }]
    let workspaceRoot = ''
    try {
      workspaceRoot = await resolveAskWorkspace(
        typeof payload.workspaceRoot === 'string' ? payload.workspaceRoot : undefined
      )
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }

    let reply: Reply | null = null
    let switchedTo: { id: string; name: string; provider: AiProvider } | null = null
    let autoRoute: string | undefined
    let autoAgent: { id: string; name: string; provider: AiProvider; model: string } | undefined
    let fromName = providerDisplayName(provider)
    let lastError = 'Token limit exceeded.'
    const kind = classifyTask(question, {
      hasFile: Boolean(file),
      fileChars: file?.content.length ?? 0
    })
    const codingTurn = kind === 'code'

    if (autoMode) {
      const chain = buildAutoChain(kind, keyedSavedAgents())
      if (!chain.length) {
        return { ok: false, error: 'Auto needs at least one saved agent with a matching API key.' }
      }
      writeAiConfig({ model: 'Auto', activeAgentId: null, provider: chain[0].provider })
      const mockFirst = process.env.VOXDEV_AUTO_MOCK_429 === '1'
      try {
        const handed = await runWithContextHandoff({
          messages: startMessages,
          chain,
          run: (attempt, messages) =>
            runFileAgent({
              provider: attempt.provider,
              model: attempt.model,
              apiKey: attempt.apiKey,
              messages,
              workspaceRoot,
              windowId: win.id,
              codingTurn,
              options: {
                fallbackModel: attempt.fallbackModel,
                allowFreeFallback: true,
                mockLimit: mockFirst && attempt.id === chain[0].id
              }
            })
        })
        reply = handed.result
        autoAgent = {
          id: handed.used.id,
          name: handed.used.name,
          provider: handed.used.provider,
          model: handed.used.model
        }
        autoRoute = autoRouteLabel({
          agentName: handed.used.name,
          resumedFrom: handed.resumedFrom?.name ?? null
        })
        if (handed.resumedFrom) {
          switchedTo = { id: handed.used.id, name: handed.used.name, provider: handed.used.provider }
          fromName = handed.resumedFrom.name
          provider = handed.resumedFrom.provider
        }
        writeAiConfig({ model: 'Auto', activeAgentId: null })
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
      }
    } else {
      // Persist last named choice so Home/Agents stay in sync.
      writeAiConfig({ provider, model })
      const active = getActiveAgent()
      fromName = active && active.provider === provider ? active.name : providerDisplayName(provider)
      const named = findAgentByName(payload.model || '') || (active && active.provider === provider ? active : null)
      const attempts: Array<{
        provider: AiProvider
        model: string
        fallbackModel?: string
        apiKey: string
        agent: { id: string; name: string; provider: AiProvider } | null
      }> = [
        {
          provider,
          model,
          fallbackModel: named ? fallbackModelForAgent(named) : undefined,
          apiKey: apiKey as string,
          agent: named
        }
      ]
      for (const agent of agentsAfterTokenLimit(named?.id ?? null, provider)) {
        attempts.push({
          provider: agent.provider,
          model: agent.model || getDefaultModelForProvider(agent.provider),
          fallbackModel: fallbackModelForAgent(agent),
          apiKey: agent.apiKey,
          agent
        })
      }

      for (let index = 0; index < attempts.length; index++) {
        const attempt = attempts[index]
        try {
          reply = await runFileAgent({
            provider: attempt.provider,
            model: attempt.model,
            apiKey: attempt.apiKey,
            messages: startMessages,
            workspaceRoot,
            windowId: win.id,
            codingTurn,
            options: { fallbackModel: attempt.fallbackModel }
          })
          if (index > 0 && attempt.agent) {
            switchedTo = attempt.agent
            writeAiConfig({
              provider: attempt.provider,
              model: attempt.agent.name,
              activeAgentId: attempt.agent.id
            })
          }
          break
        } catch (error) {
          lastError = error instanceof Error ? error.message : String(error)
          const canSwitch = isTokenLimitError(lastError) && index < attempts.length - 1
          if (!canSwitch) return { ok: false, error: lastError }
        }
      }
    }
    if (!reply) return { ok: false, error: lastError }

    try {
      appendTurn(
        win.id,
        { role: 'user', content: question },
        { role: 'assistant', content: reply.text || 'I proposed a file edit.' }
      )

      const switched = switchedTo
        ? { switchedFrom: { name: fromName, provider }, switchedTo }
        : {}
      const routed = autoRoute ? { autoRoute, autoAgent } : {}

      if (reply.fileAction) {
        rememberFollowJob(win.id, {
          actionId: reply.fileAction.id,
          workspaceRoot,
          question,
          codingTurn: true,
          autoMode,
          provider: autoAgent?.provider || provider,
          model: autoAgent?.model || model,
          steps: 0
        })
        return {
          ok: true,
          text:
            reply.text ||
            (reply.fileAction.kind === 'command'
              ? 'A terminal command is waiting for your approval.'
              : 'A file change is waiting for your approval.'),
          fileAction: reply.fileAction,
          ...switched,
          ...routed
        }
      }

      if (reply.newContent === undefined) return { ok: true, text: reply.text || '', ...switched, ...routed }

      if (!file) {
        return {
          ok: true,
          text: [reply.text, 'Edit ke liye pehle koi file kholo.'].filter(Boolean).join('\n\n'),
          ...switched,
          ...routed
        }
      }

      const proposal = createProposedEdit({
        fileName: file.name,
        filePath: file.path,
        originalContent: file.content,
        proposedContent: reply.newContent,
        version: file.version
      })

      return {
        ok: true,
        text: reply.text || 'I proposed a file edit.',
        proposal: { ...proposal, diffPreview: previewDiff(file.content, reply.newContent) },
        ...switched,
        ...routed
      }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  ipcMain.handle(
    'ai:apply-file-action',
    async (
      event,
      payload: { id?: string; approve?: boolean }
    ): Promise<
      | { ok: true; text: string; followText?: string; fileAction?: FileAction }
      | { ok: false; error: string }
    > => {
      const win = BrowserWindow.fromWebContents(event.sender)
      if (!win) return { ok: false, error: 'No window' }
      const id = typeof payload?.id === 'string' ? payload.id : ''
      if (!id) return { ok: false, error: 'Missing file action.' }
      const approve = payload?.approve === true
      const job = followJobForAction(win.id, id)
      const applied = await applyPendingFileAction(win.id, id, approve)
      if (!applied.ok) return applied
      if (!approve || !job) {
        if (job) clearFollowJob(win.id)
        return applied
      }
      if (followStepLimitReached(job)) {
        clearFollowJob(win.id)
        return {
          ok: true,
          text: applied.text,
          followText: 'The remaining steps stopped after too many approvals. Ask again to continue.'
        }
      }
      try {
        const follow = await continueApprovedJob(win.id, job, applied.text)
        advanceFollowJob(win.id, follow.fileAction?.id ?? null)
        return {
          ok: true,
          text: applied.text,
          followText: follow.text,
          fileAction: follow.fileAction
        }
      } catch (error) {
        clearFollowJob(win.id)
        return {
          ok: true,
          text: applied.text,
          followText: `The last step finished, but the next step could not be planned: ${
            error instanceof Error ? error.message : String(error)
          }`
        }
      }
    }
  )
}
