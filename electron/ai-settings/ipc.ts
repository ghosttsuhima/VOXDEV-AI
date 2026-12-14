import { ipcMain } from 'electron'
import {
  clearGoogleApiKey,
  getAiSettingsDir,
  getDefaultModel,
  hasGoogleApiKey,
  readAiConfig,
  setGoogleApiKey,
  writeAiConfig
} from './store'

export type AiSettingsSnapshot = {
  provider: 'google'
  model: string
  settingsDir: string
  defaultModel: string
  hasApiKey: boolean
}

function snapshot(): AiSettingsSnapshot {
  const config = readAiConfig()
  return {
    provider: 'google',
    model: config.model,
    settingsDir: getAiSettingsDir(),
    defaultModel: getDefaultModel(),
    hasApiKey: hasGoogleApiKey()
  }
}

export function registerAiSettingsIpc(): void {
  ipcMain.handle('ai-settings:get', (): AiSettingsSnapshot => snapshot())

  ipcMain.handle(
    'ai-settings:set-key',
    (_event, payload: { key: string }): { ok: boolean; hasApiKey?: boolean; error?: string } => {
      try {
        const key = typeof payload?.key === 'string' ? payload.key : ''
        if (!key.trim()) return { ok: false, hasApiKey: false, error: 'Empty key' }
        setGoogleApiKey(key)
        const saved = hasGoogleApiKey()
        if (!saved) return { ok: false, hasApiKey: false, error: 'Key write did not persist' }
        return { ok: true, hasApiKey: true }
      } catch (error) {
        return {
          ok: false,
          hasApiKey: false,
          error: error instanceof Error ? error.message : String(error)
        }
      }
    }
  )

  ipcMain.handle('ai-settings:clear-key', (): { ok: boolean; error?: string } => {
    try {
      clearGoogleApiKey()
      return { ok: true }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  ipcMain.handle(
    'ai-settings:set-model',
    (_event, payload: { model: string }): AiSettingsSnapshot => {
      const model = typeof payload?.model === 'string' ? payload.model : getDefaultModel()
      writeAiConfig({ model })
      return snapshot()
    }
  )
}
