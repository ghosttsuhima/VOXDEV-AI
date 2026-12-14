import { ipcMain } from 'electron'
import type { AiProvider } from '../ai/askAI'
import {
  clearProviderApiKey,
  defaultAgentLabel,
  getAgentLabel,
  getAiSettingsDir,
  getDefaultModel,
  getDefaultProvider,
  getSecretsLocations,
  hasProviderApiKey,
  readAiConfig,
  registerProjectSecretsRoot,
  setProviderAgentLabel,
  setProviderApiKey,
  writeAiConfig,
  type AgentLabels
} from './store'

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
  agentLabels: {
    groq: string
    google: string
    openrouter: string
  }
}

function resolvedLabels(map?: AgentLabels | null): AiSettingsSnapshot['agentLabels'] {
  const labels = map ?? readAiConfig().agentLabels
  return {
    groq: getAgentLabel('groq', labels),
    google: getAgentLabel('google', labels),
    openrouter: getAgentLabel('openrouter', labels)
  }
}

function snapshot(): AiSettingsSnapshot {
  const config = readAiConfig()
  const locs = getSecretsLocations()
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
    agentLabels: resolvedLabels(config.agentLabels)
  }
}

function asProvider(value: unknown): AiProvider {
  if (value === 'google') return 'google'
  if (value === 'openrouter') return 'openrouter'
  return 'groq'
}

export function registerAiSettingsIpc(): void {
  try {
    registerProjectSecretsRoot('C:\\Projects\\VOXDEV-AI')
  } catch {
    /* ignore */
  }

  ipcMain.handle('ai-settings:get', (): AiSettingsSnapshot => snapshot())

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
    (_event, payload: { provider: string }): AiSettingsSnapshot => {
      const provider = asProvider(payload?.provider)
      writeAiConfig({ provider, model: 'Auto' })
      return snapshot()
    }
  )

  ipcMain.handle(
    'ai-settings:set-key',
    (
      _event,
      payload: { key: string; provider?: string; agentLabel?: string }
    ): {
      ok: boolean
      hasApiKey?: boolean
      hasGroqKey?: boolean
      hasGoogleKey?: boolean
      hasOpenRouterKey?: boolean
      provider?: AiProvider
      agentLabels?: AiSettingsSnapshot['agentLabels']
      error?: string
    } => {
      try {
        const provider = asProvider(payload?.provider ?? readAiConfig().provider)
        const key = typeof payload?.key === 'string' ? payload.key : ''
        if (!key.trim()) return { ok: false, hasApiKey: false, provider, error: 'Empty key' }
        // Side-by-side: only writes this provider's file; never clears siblings.
        setProviderApiKey(provider, key)
        const labelRaw =
          typeof payload?.agentLabel === 'string' ? payload.agentLabel : defaultAgentLabel(provider)
        // Persist custom agent name with the key save (siblings' labels kept).
        setProviderAgentLabel(provider, labelRaw)
        writeAiConfig({ provider, model: 'Auto' })
        const saved = hasProviderApiKey(provider)
        const flags = {
          hasGroqKey: hasProviderApiKey('groq'),
          hasGoogleKey: hasProviderApiKey('google'),
          hasOpenRouterKey: hasProviderApiKey('openrouter')
        }
        if (!saved) {
          return {
            ok: false,
            hasApiKey: false,
            ...flags,
            provider,
            agentLabels: resolvedLabels(),
            error: 'Key write did not persist'
          }
        }
        return { ok: true, hasApiKey: true, ...flags, provider, agentLabels: resolvedLabels() }
      } catch (error) {
        return {
          ok: false,
          hasApiKey: false,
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
      agentLabels?: AiSettingsSnapshot['agentLabels']
      error?: string
    } => {
      try {
        const provider = asProvider(payload?.provider ?? readAiConfig().provider)
        clearProviderApiKey(provider)
        return {
          ok: true,
          hasGroqKey: hasProviderApiKey('groq'),
          hasGoogleKey: hasProviderApiKey('google'),
          hasOpenRouterKey: hasProviderApiKey('openrouter'),
          agentLabels: resolvedLabels()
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
}
