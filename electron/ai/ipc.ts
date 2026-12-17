import { BrowserWindow, ipcMain } from 'electron'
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
import { buildUserPrompt, createProposedEdit, isSecretFileName, previewDiff } from './edits'
import {
  clearProviderApiKey,
  getActiveAgent,
  getDefaultModel,
  getProviderApiKey,
  getVoiceApiKey,
  getVoiceSettings,
  getVoiceTtsApiKey,
  hasVoiceApiKey,
  listSavedAgents,
  readAiConfig,
  findAgentByName,
  resolveProviderFromSavedAgents,
  upsertSavedAgent,
  setProviderApiKey,
  writeAiConfig
} from '../ai-settings/store'
import {
  HEYGEN_VOICE_PROVIDER_LABEL,
  HEYGEN_VOICE_TURBO_MODEL,
  synthesizeHeygenVoiceTurbo,
  type TtsResult
} from './tts'
import { transcribeSpeech, type SttResult } from './stt'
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
    return { provider: byName.provider, model: getDefaultModelForProvider(byName.provider) }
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
  return /token|context[_ ]length|context window|maximum context|max(?:imum)? tokens|rate[\s-]?limit|too many requests|\b429\b|quota|tokens per|\btpm\b|request too large|payload too large/i.test(
    message
  )
}

function agentsAfterTokenLimit(current: AiProvider): Array<{
  id: string
  name: string
  provider: AiProvider
  apiKey: string
}> {
  const seen = new Set<AiProvider>([current])
  const next: Array<{ id: string; name: string; provider: AiProvider; apiKey: string }> = []
  for (const agent of listSavedAgents()) {
    if (seen.has(agent.provider)) continue
    const apiKey = getProviderApiKey(agent.provider)
    if (!apiKey) continue
    try {
      assertKeyMatchesProvider(agent.provider, apiKey)
    } catch {
      continue
    }
    seen.add(agent.provider)
    next.push({ id: agent.id, name: agent.name, provider: agent.provider, apiKey })
  }
  return next
}

export function registerAiIpc(): void {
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
      const groqApiKey = getProviderApiKey('groq')
      const openRouterApiKey = getVoiceApiKey() || getProviderApiKey('openrouter')
      return transcribeSpeech({
        audioBase64,
        format,
        language,
        groqApiKey,
        openRouterApiKey
      })
    }
  )

  ipcMain.handle('ai:stt-status', (): {
    ok: true
    hasGroqKey: boolean
    hasOpenRouterKey: boolean
    hasVoiceKey: boolean
    preferredBackend: 'groq' | 'openrouter' | null
  } => {
    const hasGroqKey = Boolean(getProviderApiKey('groq'))
    const hasVoiceKey = Boolean(getVoiceApiKey())
    const hasOpenRouterKey = Boolean(getProviderApiKey('openrouter'))
    return {
      ok: true,
      hasGroqKey,
      hasOpenRouterKey,
      hasVoiceKey,
      preferredBackend: hasGroqKey ? 'groq' : hasVoiceKey || hasOpenRouterKey ? 'openrouter' : null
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
      const apiKey = getVoiceTtsApiKey()
      if (!apiKey) {
        return {
          ok: false,
          error: `${HEYGEN_VOICE_PROVIDER_LABEL} key not set. Add an OpenRouter (sk-or-v1) key under Voice / HeyGen in settings.`
        }
      }
      const voice =
        typeof payload?.voice === 'string' && payload.voice.trim()
          ? payload.voice
          : voiceCfg.voiceId
      return synthesizeHeygenVoiceTurbo({
        text,
        apiKey,
        voice,
        model: voiceCfg.model || HEYGEN_VOICE_TURBO_MODEL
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
      hasVoiceKey: hasVoiceApiKey(),
      hasFallbackOpenRouterKey: Boolean(getProviderApiKey('openrouter')),
      providerLabel: HEYGEN_VOICE_PROVIDER_LABEL,
      model: voice.model || HEYGEN_VOICE_TURBO_MODEL,
      voiceId: voice.voiceId
    }
  })

  ipcMain.handle('ai:ask', async (event, payload: AiAskPayload): Promise<AiAskResult> => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return { ok: false, error: 'No window' }

    const question = typeof payload?.question === 'string' ? payload.question.trim() : ''
    if (!question) return { ok: false, error: 'Empty question' }

    let { provider, model } = resolveProviderAndModel(payload.model, payload.provider)
    // Prefer explicit UI provider when the model string is Auto / agent label.
    if (payload.provider && (payload.model === 'Auto' || !payload.model?.trim())) {
      provider = payload.provider
      model = getDefaultModelForProvider(provider)
    }

    let apiKey = getProviderApiKey(provider)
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

    // Persist last choice so Home/Agents stay in sync.
    writeAiConfig({ provider, model })

    let file = payload.file ?? null
    if (file && isSecretFileName(file.name)) file = null

    const prompt = buildUserPrompt(question, file ? { name: file.name, content: file.content } : null)
    const history = getHistory(win.id)
    const active = getActiveAgent()
    const fromName =
      active && active.provider === provider ? active.name : providerDisplayName(provider)
    const attempts: Array<{
      provider: AiProvider
      model: string
      apiKey: string
      agent: { id: string; name: string; provider: AiProvider } | null
    }> = [{ provider, model, apiKey, agent: active && active.provider === provider ? active : null }]
    for (const agent of agentsAfterTokenLimit(provider)) {
      attempts.push({
        provider: agent.provider,
        model: getDefaultModelForProvider(agent.provider),
        apiKey: agent.apiKey,
        agent
      })
    }

    let reply: Awaited<ReturnType<typeof askAI>> | null = null
    let switchedTo: { id: string; name: string; provider: AiProvider } | null = null
    let lastError = 'Token limit exceeded.'
    for (let index = 0; index < attempts.length; index++) {
      const attempt = attempts[index]
      try {
        reply = await askAI([...history, { role: 'user', content: prompt }], {
          provider: attempt.provider,
          model: attempt.model,
          apiKey: attempt.apiKey
        })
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
        const canSwitch = isTokenLimitError(lastError) && index < attempts.length - 1
        if (!canSwitch) return { ok: false, error: lastError }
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

      if (reply.newContent === undefined) return { ok: true, text: reply.text || '', ...switched }

      if (!file) {
        return {
          ok: true,
          text: [reply.text, 'Edit ke liye pehle koi file kholo.'].filter(Boolean).join('\n\n'),
          ...switched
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
        ...switched
      }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })
}
