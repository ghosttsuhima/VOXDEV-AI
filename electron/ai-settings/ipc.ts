import { ipcMain } from 'electron'
import type { AiProvider } from '../ai/askAI'
import {
  clearProviderApiKey,
  getAiSettingsDir,
  getDefaultModel,
  getDefaultProvider,
  getSecretsLocations,
  hasProviderApiKey,
  readAiConfig,
  registerProjectSecretsRoot,
  setProviderApiKey,
  writeAiConfig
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
    hasGoogleKey: hasProviderApiKey('google')
  }
}

function asProvider(value: unknown): AiProvider {
  return value === 'google' ? 'google' : 'groq'
}

export function registerAiSettingsIpc(): void {
  // Prefer this repo as the project-local encrypted mirror root when present.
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
      // Switch agent name only — store Auto so askAI routes to that provider’s default model.
      writeAiConfig({ provider, model: 'Auto' })
      return snapshot()
    }
  )

  ipcMain.handle(
    'ai-settings:set-key',
    (
      _event,
      payload: { key: string; provider?: string }
    ): {
      ok: boolean
      hasApiKey?: boolean
      hasGroqKey?: boolean
      hasGoogleKey?: boolean
      provider?: AiProvider
      error?: string
    } => {
      try {
        const provider = asProvider(payload?.provider ?? readAiConfig().provider)
        const key = typeof payload?.key === 'string' ? payload.key : ''
        if (!key.trim()) return { ok: false, hasApiKey: false, provider, error: 'Empty key' }
        // Side-by-side: only writes this provider's file; never clears the other.
        setProviderApiKey(provider, key)
        writeAiConfig({ provider })
        const saved = hasProviderApiKey(provider)
        if (!saved) {
          return {
            ok: false,
            hasApiKey: false,
            hasGroqKey: hasProviderApiKey('groq'),
            hasGoogleKey: hasProviderApiKey('google'),
            provider,
            error: 'Key write did not persist'
          }
        }
        return {
          ok: true,
          hasApiKey: true,
          hasGroqKey: hasProviderApiKey('groq'),
          hasGoogleKey: hasProviderApiKey('google'),
          provider
        }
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
      error?: string
    } => {
      try {
        const provider = asProvider(payload?.provider ?? readAiConfig().provider)
        // Clears only the named provider; sibling keys remain.
        clearProviderApiKey(provider)
        return {
          ok: true,
          hasGroqKey: hasProviderApiKey('groq'),
          hasGoogleKey: hasProviderApiKey('google')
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
