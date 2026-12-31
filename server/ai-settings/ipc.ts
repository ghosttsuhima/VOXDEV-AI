import { ipcMain } from 'electron'
import type { AiProvider } from '../ai/askAI'
import {
  clearProviderApiKey,
  clearSerperApiKey,
  clearVoiceApiKey,
  defaultAgentLabel,
  getAgentLabel,
  getAiSettingsDir,
  getDefaultModel,
  getDefaultProvider,
  getSecretsLocations,
  getElevenLabsFileKey,
  getVoiceApiKey,
  getVoiceSettings,
  hasProviderApiKey,
  hasSerperApiKey,
  hasVoiceApiKey,
  ensureBuiltinAgents,
  listSavedAgents,
  readAiConfig,
  registerProjectSecretsRoot,
  removeSavedAgent,
  setAgentApiKey,
  setProviderApiKey,
  setSerperApiKey,
  setVoiceApiKey,
  upsertSavedAgent,
  usingTeamApi,
  writeAiConfig,
  writeVoiceSettings,
  type AgentLabels,
  type SavedAgent,
  type VoiceSettings
} from './store'
import { detectKeyKind, providerDisplayName } from './keyFingerprint'
import { builtinAgentForName } from '../ai/builtinAgents'
import { ELEVENLABS_VOICE_MODEL, ELEVENLABS_VOICE_PROVIDER_LABEL, elevenLabsKeyCandidates } from '../ai/tts'
import { refreshTeamApi, teamAgents, teamApiConfigured, teamApiReady, teamVoiceReady } from '../ai/teamApi'

export type AiSettingsSnapshot = {
  provider: AiProvider
  model: string
  settingsDir: string
  projectSecretsDir: string | null
  projectRoot: string | null
  defaultModel: string
  defaultProvider: AiProvider
  hasApiKey: boolean
  hasGroqKey: boolean
  hasGoogleKey: boolean
  hasOpenRouterKey: boolean
  hasNvidiaKey: boolean
  /** Dedicated voice key slot. ElevenLabs prefers ELEVENLABS_API_KEY in .env. */
  hasVoiceKey: boolean
  hasSerperKey: boolean
  voiceProviderLabel: string
  voiceModel: string
  voice: VoiceSettings
  agentLabels: {
    groq: string
    google: string
    openrouter: string
    nvidia: string
  }
  agents: SavedAgent[]
  activeAgentId: string | null
  teamApi: boolean
  teamAgents: Array<{ name: string; provider: AiProvider; model: string; role: string }>
}

function resolvedLabels(map?: AgentLabels | null): AiSettingsSnapshot['agentLabels'] {
  const labels = map ?? readAiConfig().agentLabels
  return {
    groq: getAgentLabel('groq', labels),
    google: getAgentLabel('google', labels),
    openrouter: getAgentLabel('openrouter', labels),
    nvidia: getAgentLabel('nvidia', labels)
  }
}

function snapshot(): AiSettingsSnapshot {
  ensureBuiltinAgents()
  const config = readAiConfig()
  const locs = getSecretsLocations()
  const voice = config.voice || getVoiceSettings()
  return {
    provider: config.provider,
    model: config.model,
    settingsDir: getAiSettingsDir(),
    projectSecretsDir: locs.projectSecretsDir,
    projectRoot: locs.projectRoot,
    defaultModel: getDefaultModel(),
    defaultProvider: getDefaultProvider(),
    hasApiKey: hasProviderApiKey(config.provider),
    hasGroqKey: hasProviderApiKey('groq'),
    hasGoogleKey: hasProviderApiKey('google'),
    hasOpenRouterKey: hasProviderApiKey('openrouter'),
    hasNvidiaKey: hasProviderApiKey('nvidia'),
    hasVoiceKey:
      hasVoiceApiKey() ||
      elevenLabsKeyCandidates(getVoiceApiKey(), getElevenLabsFileKey()).length > 0 ||
      teamVoiceReady(),
    hasSerperKey: hasSerperApiKey(),
    voiceProviderLabel: ELEVENLABS_VOICE_PROVIDER_LABEL,
    voiceModel: voice.model || ELEVENLABS_VOICE_MODEL,
    voice,
    agentLabels: resolvedLabels(config.agentLabels),
    agents: config.agents,
    activeAgentId: config.activeAgentId,
    teamApi: teamApiConfigured() || teamApiReady() || usingTeamApi(),
    teamAgents: teamAgents()
  }
}

function asProvider(value: unknown): AiProvider {
  if (value === 'google') return 'google'
  if (value === 'openrouter') return 'openrouter'
  if (value === 'nvidia') return 'nvidia'
  return 'groq'
}

export function registerAiSettingsIpc(): void {
  try {
    registerProjectSecretsRoot('C:\\Projects\\VOXDEV-AI')
  } catch {
    /* ignore */
  }
  try {
    ensureBuiltinAgents()
  } catch {
    /* ignore */
  }
  void refreshTeamApi(true)
    .then(() => {
      try {
        ensureBuiltinAgents()
      } catch {
        /* ignore */
      }
    })
    .catch(() => {
      /* ignore */
    })

  ipcMain.handle('ai-settings:get', async (): Promise<AiSettingsSnapshot> => {
    await refreshTeamApi()
    return snapshot()
  })

  ipcMain.handle(
    'ai-settings:register-project',
    (_event, payload: { folderPath?: string }): AiSettingsSnapshot => {
      const folder = typeof payload?.folderPath === 'string' ? payload.folderPath.trim() : ''
      if (folder) registerProjectSecretsRoot(folder)
      return snapshot()
    }
  )

  ipcMain.handle(
    'ai-settings:set-provider',
    async (_event, payload: { provider: string; agentId?: string }): Promise<AiSettingsSnapshot> => {
      await refreshTeamApi()
      const provider = asProvider(payload?.provider)
      const agentId = typeof payload?.agentId === 'string' ? payload.agentId : undefined
      writeAiConfig({
        provider,
        model: 'Auto',
        ...(agentId ? { activeAgentId: agentId } : {})
      })
      return snapshot()
    }
  )

  ipcMain.handle(
    'ai-settings:set-key',
    (
      _event,
      payload: { key: string; provider?: string; agentLabel?: string; agentId?: string }
    ): {
      ok: boolean
      hasApiKey?: boolean
      hasGroqKey?: boolean
      hasGoogleKey?: boolean
      hasOpenRouterKey?: boolean
      hasNvidiaKey?: boolean
      provider?: AiProvider
      agentLabels?: AiSettingsSnapshot['agentLabels']
      agents?: SavedAgent[]
      activeAgentId?: string | null
      labelOnly?: boolean
      reboundFrom?: AiProvider
      reboundTo?: AiProvider
      reboundMessage?: string
      error?: string
    } => {
      try {
        const tabProvider = asProvider(payload?.provider ?? readAiConfig().provider)
        const key = typeof payload?.key === 'string' ? payload.key.trim() : ''
        const labelRaw =
          typeof payload?.agentLabel === 'string'
            ? payload.agentLabel
            : defaultAgentLabel(tabProvider)
        const agentId = typeof payload?.agentId === 'string' ? payload.agentId : undefined
        const flagsOf = () => ({
          hasGroqKey: hasProviderApiKey('groq'),
          hasGoogleKey: hasProviderApiKey('google'),
          hasOpenRouterKey: hasProviderApiKey('openrouter'),
          hasNvidiaKey: hasProviderApiKey('nvidia')
        })
        const providerReady = hasProviderApiKey(tabProvider)
        const modelForLabel = (): string | undefined => {
          const builtin = builtinAgentForName(labelRaw)
          return builtin?.model
        }

        // Label-only: upsert named agent; never remove siblings; never clear keys.
        if (!key) {
          if (!providerReady) {
            return {
              ok: false,
              hasApiKey: false,
              provider: tabProvider,
              ...flagsOf(),
              error: 'Empty key'
            }
          }
          const { agent } = upsertSavedAgent({
            name: labelRaw,
            provider: tabProvider,
            id: agentId,
            model: modelForLabel()
          })
          writeAiConfig({ provider: tabProvider, model: 'Auto', activeAgentId: agent.id })
          const snap = snapshot()
          return {
            ok: true,
            hasApiKey: true,
            ...flagsOf(),
            provider: tabProvider,
            agentLabels: snap.agentLabels,
            agents: snap.agents,
            activeAgentId: snap.activeAgentId,
            labelOnly: true
          }
        }

        const kind = detectKeyKind(key)
        let provider: AiProvider = tabProvider
        let reboundFrom: AiProvider | undefined
        if (kind !== 'unknown' && kind !== tabProvider) {
          provider = kind
          reboundFrom = tabProvider
        }

        // Side-by-side key file; upsert named agent only — never removes other agents.
        setProviderApiKey(provider, key)
        const { agent } = upsertSavedAgent({
          name: labelRaw,
          provider,
          id: agentId,
          model: modelForLabel()
        })
        setAgentApiKey(agent.name, key)
        writeAiConfig({ provider, model: 'Auto', activeAgentId: agent.id })
        const flags = flagsOf()
        const saved = hasProviderApiKey(provider)
        const snap = snapshot()
        if (!saved) {
          return {
            ok: false,
            hasApiKey: false,
            ...flags,
            provider,
            agentLabels: snap.agentLabels,
            agents: snap.agents,
            activeAgentId: snap.activeAgentId,
            error: 'Key write did not persist'
          }
        }
        return {
          ok: true,
          hasApiKey: true,
          ...flags,
          provider,
          agentLabels: snap.agentLabels,
          agents: snap.agents,
          activeAgentId: snap.activeAgentId,
          ...(reboundFrom
            ? {
                reboundFrom,
                reboundTo: provider,
                reboundMessage: `Key looks like ${providerDisplayName(provider)} — saved under ${providerDisplayName(provider)} (not ${providerDisplayName(reboundFrom)}). Agent “${agent.name}” kept; other agents unchanged.`
              }
            : {})
        }
      } catch (error) {
        return {
          ok: false,
          hasApiKey: false,
          ...{
            hasGroqKey: hasProviderApiKey('groq'),
            hasGoogleKey: hasProviderApiKey('google'),
            hasOpenRouterKey: hasProviderApiKey('openrouter'),
            hasNvidiaKey: hasProviderApiKey('nvidia')
          },
          agents: listSavedAgents(),
          error: error instanceof Error ? error.message : String(error)
        }
      }
    }
  )

  ipcMain.handle(
    'ai-settings:remove-agent',
    (
      _event,
      payload: { agentId?: string }
    ): AiSettingsSnapshot & { ok: boolean; error?: string } => {
      try {
        const id = typeof payload?.agentId === 'string' ? payload.agentId.trim() : ''
        if (!id) return { ok: false, ...snapshot(), error: 'Missing agent id' }
        removeSavedAgent(id)
        return { ok: true, ...snapshot() }
      } catch (error) {
        return {
          ok: false,
          ...snapshot(),
          error: error instanceof Error ? error.message : String(error)
        }
      }
    }
  )

  ipcMain.handle(
    'ai-settings:set-agent-label',
    (
      _event,
      payload: { provider?: string; agentLabel?: string; agentId?: string }
    ): AiSettingsSnapshot & { ok: boolean; error?: string } => {
      try {
        const provider = asProvider(payload?.provider ?? readAiConfig().provider)
        const labelRaw =
          typeof payload?.agentLabel === 'string' ? payload.agentLabel : defaultAgentLabel(provider)
        const agentId = typeof payload?.agentId === 'string' ? payload.agentId : undefined
        upsertSavedAgent({ name: labelRaw, provider, id: agentId })
        return { ok: true, ...snapshot() }
      } catch (error) {
        return {
          ok: false,
          ...snapshot(),
          error: error instanceof Error ? error.message : String(error)
        }
      }
    }
  )

  ipcMain.handle(
    'ai-settings:clear-key',
    (
      _event,
      payload?: { provider?: string }
    ): {
      ok: boolean
      hasGroqKey?: boolean
      hasGoogleKey?: boolean
      hasOpenRouterKey?: boolean
      hasNvidiaKey?: boolean
      agentLabels?: AiSettingsSnapshot['agentLabels']
      agents?: SavedAgent[]
      error?: string
    } => {
      try {
        const provider = asProvider(payload?.provider ?? readAiConfig().provider)
        // Clears key only — named agents stay in the list until explicitly removed.
        clearProviderApiKey(provider)
        const snap = snapshot()
        return {
          ok: true,
          hasGroqKey: snap.hasGroqKey,
          hasGoogleKey: snap.hasGoogleKey,
          hasOpenRouterKey: snap.hasOpenRouterKey,
          hasNvidiaKey: snap.hasNvidiaKey,
          agentLabels: snap.agentLabels,
          agents: snap.agents
        }
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) }
      }
    }
  )

  ipcMain.handle(
    'ai-settings:set-model',
    (_event, payload: { model: string }): AiSettingsSnapshot => {
      const model = typeof payload?.model === 'string' ? payload.model : getDefaultModel()
      writeAiConfig({ model })
      return snapshot()
    }
  )

  ipcMain.handle(
    'ai-settings:set-voice-key',
    (
      _event,
      payload: { key?: string }
    ): AiSettingsSnapshot & { ok: boolean; error?: string } => {
      try {
        const key = typeof payload?.key === 'string' ? payload.key.trim() : ''
        if (!key) {
          return { ok: false, ...snapshot(), error: 'Empty voice key' }
        }
        if (!key.startsWith('sk_') || key.startsWith('sk-or-')) {
          return {
            ok: false,
            ...snapshot(),
            error: 'Paste an ElevenLabs API key (sk_…). Chat keys stay in their own slot. .env is used when this slot is empty.'
          }
        }
        setVoiceApiKey(key)
        if (!hasVoiceApiKey()) {
          return { ok: false, ...snapshot(), error: 'Voice key write did not persist' }
        }
        return { ok: true, ...snapshot() }
      } catch (error) {
        return {
          ok: false,
          ...snapshot(),
          error: error instanceof Error ? error.message : String(error)
        }
      }
    }
  )

  ipcMain.handle(
    'ai-settings:clear-voice-key',
    (): AiSettingsSnapshot & { ok: boolean; error?: string } => {
      try {
        clearVoiceApiKey()
        return { ok: true, ...snapshot() }
      } catch (error) {
        return {
          ok: false,
          ...snapshot(),
          error: error instanceof Error ? error.message : String(error)
        }
      }
    }
  )

  ipcMain.handle(
    'ai-settings:set-serper-key',
    (
      _event,
      payload: { key?: string }
    ): AiSettingsSnapshot & { ok: boolean; error?: string } => {
      try {
        const key = typeof payload?.key === 'string' ? payload.key.trim() : ''
        if (!key) {
          return { ok: false, ...snapshot(), error: 'Empty Serper key' }
        }
        if (key.startsWith('sk-or-') || key.startsWith('sk_') || key.startsWith('gsk_') || key.startsWith('AIza')) {
          return {
            ok: false,
            ...snapshot(),
            error: 'Paste a Serper API key from serper.dev. Chat and voice keys stay in their own slots.'
          }
        }
        setSerperApiKey(key)
        if (!hasSerperApiKey()) {
          return { ok: false, ...snapshot(), error: 'Serper key write did not persist' }
        }
        return { ok: true, ...snapshot() }
      } catch (error) {
        return {
          ok: false,
          ...snapshot(),
          error: error instanceof Error ? error.message : String(error)
        }
      }
    }
  )

  ipcMain.handle(
    'ai-settings:clear-serper-key',
    (): AiSettingsSnapshot & { ok: boolean; error?: string } => {
      try {
        clearSerperApiKey()
        return { ok: true, ...snapshot() }
      } catch (error) {
        return {
          ok: false,
          ...snapshot(),
          error: error instanceof Error ? error.message : String(error)
        }
      }
    }
  )

  ipcMain.handle(
    'ai-settings:set-voice',
    (
      _event,
      payload: { enabled?: boolean; voiceId?: string; model?: string }
    ): AiSettingsSnapshot & { ok: boolean; error?: string } => {
      try {
        writeVoiceSettings({
          ...(typeof payload?.enabled === 'boolean' ? { enabled: payload.enabled } : {}),
          ...(typeof payload?.voiceId === 'string' ? { voiceId: payload.voiceId } : {}),
          ...(typeof payload?.model === 'string' ? { model: payload.model } : {})
        })
        return { ok: true, ...snapshot() }
      } catch (error) {
        return {
          ok: false,
          ...snapshot(),
          error: error instanceof Error ? error.message : String(error)
        }
      }
    }
  )
}
