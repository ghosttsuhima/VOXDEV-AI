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

  ipcMain.handle('ai-settings:set-key', (_event, payload: { key: string }): { ok: boolean } => {
    const key = typeof payload?.key === 'string' ? payload.key : ''
    setGoogleApiKey(key)
    return { ok: true }
  })

  ipcMain.handle('ai-settings:clear-key', (): { ok: boolean } => {
    clearGoogleApiKey()
    return { ok: true }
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
