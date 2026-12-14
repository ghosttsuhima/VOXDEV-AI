import { ipcMain } from 'electron'
import {
  clearAnthropicApiKey,
  getAiSettingsDir,
  getDefaultModel,
  hasAnthropicApiKey,
  readAiConfig,
  setAnthropicApiKey,
  writeAiConfig
} from './store'

export type AiSettingsSnapshot = {
  hasApiKey: boolean
  model: string
  settingsDir: string
  defaultModel: string
}

export function registerAiSettingsIpc(): void {
  ipcMain.handle('ai-settings:get', (): AiSettingsSnapshot => {
    const config = readAiConfig()
    return {
      hasApiKey: hasAnthropicApiKey(),
      model: config.model,
      settingsDir: getAiSettingsDir(),
      defaultModel: getDefaultModel()
    }
  })

  ipcMain.handle('ai-settings:set-key', (_event, payload: { key: string }): { ok: boolean } => {
    const key = typeof payload?.key === 'string' ? payload.key : ''
    setAnthropicApiKey(key)
    return { ok: true }
  })

  ipcMain.handle('ai-settings:clear-key', (): { ok: boolean } => {
    clearAnthropicApiKey()
    return { ok: true }
  })

  ipcMain.handle(
    'ai-settings:set-model',
    (_event, payload: { model: string }): AiSettingsSnapshot => {
      const model = typeof payload?.model === 'string' ? payload.model : getDefaultModel()
      writeAiConfig({ model })
      return {
        hasApiKey: hasAnthropicApiKey(),
        model: readAiConfig().model,
        settingsDir: getAiSettingsDir(),
        defaultModel: getDefaultModel()
      }
    }
  )
}
