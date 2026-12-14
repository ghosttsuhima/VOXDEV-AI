import { ipcMain } from 'electron'
import type { AiProvider } from '../ai/askAI'
import {
  clearProviderApiKey,
  getAiSettingsDir,
  getDefaultModel,
  getDefaultProvider,
  hasProviderApiKey,
  readAiConfig,
  setProviderApiKey,
  writeAiConfig
} from './store'

export type AiSettingsSnapshot = {
  provider: AiProvider
  model: string
  settingsDir: string
  defaultModel: string
  defaultProvider: AiProvider
  hasApiKey: boolean
  hasGroqKey: boolean
  hasGoogleKey: boolean
}

function snapshot(): AiSettingsSnapshot {
  const config = readAiConfig()
  return {
    provider: config.provider,
    model: config.model,
    settingsDir: getAiSettingsDir(),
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
  ipcMain.handle('ai-settings:get', (): AiSettingsSnapshot => snapshot())

  ipcMain.handle(
    'ai-settings:set-provider',
    (_event, payload: { provider: string }): AiSettingsSnapshot => {
      writeAiConfig({ provider: asProvider(payload?.provider) })
      return snapshot()
    }
  )

  ipcMain.handle(
    'ai-settings:set-key',
    (
      _event,
      payload: { key: string; provider?: string }
    ): { ok: boolean; hasApiKey?: boolean; provider?: AiProvider; error?: string } => {
      try {
        const provider = asProvider(payload?.provider ?? readAiConfig().provider)
        const key = typeof payload?.key === 'string' ? payload.key : ''
        if (!key.trim()) return { ok: false, hasApiKey: false, provider, error: 'Empty key' }
        setProviderApiKey(provider, key)
        // Selecting this provider when saving a key keeps home chat consistent.
        writeAiConfig({ provider })
        const saved = hasProviderApiKey(provider)
        if (!saved) return { ok: false, hasApiKey: false, provider, error: 'Key write did not persist' }
        return { ok: true, hasApiKey: true, provider }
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
    ): { ok: boolean; error?: string } => {
      try {
        const provider = asProvider(payload?.provider ?? readAiConfig().provider)
        clearProviderApiKey(provider)
        return { ok: true }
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
