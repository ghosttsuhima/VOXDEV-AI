import { ipcMain } from 'electron'
import { checkOllama } from '../ai/askAI'
import {
  getAiSettingsDir,
  getDefaultModel,
  getDefaultOllamaBaseUrl,
  readAiConfig,
  writeAiConfig
} from './store'

export type AiSettingsSnapshot = {
  provider: 'ollama'
  model: string
  ollamaBaseUrl: string
  settingsDir: string
  defaultModel: string
  ollamaOk: boolean
  ollamaModels: string[]
  ollamaError?: string
}

async function snapshot(): Promise<AiSettingsSnapshot> {
  const config = readAiConfig()
  const status = await checkOllama(config.ollamaBaseUrl)
  return {
    provider: 'ollama',
    model: config.model,
    ollamaBaseUrl: config.ollamaBaseUrl,
    settingsDir: getAiSettingsDir(),
    defaultModel: getDefaultModel(),
    ollamaOk: status.ok,
    ollamaModels: status.models,
    ollamaError: status.error
  }
}

export function registerAiSettingsIpc(): void {
  ipcMain.handle('ai-settings:get', async (): Promise<AiSettingsSnapshot> => snapshot())

  ipcMain.handle(
    'ai-settings:set-model',
    async (_event, payload: { model: string }): Promise<AiSettingsSnapshot> => {
      const model = typeof payload?.model === 'string' ? payload.model : getDefaultModel()
      writeAiConfig({ model })
      return snapshot()
    }
  )

  ipcMain.handle(
    'ai-settings:set-ollama-base-url',
    async (_event, payload: { baseUrl: string }): Promise<AiSettingsSnapshot> => {
      const baseUrl =
        typeof payload?.baseUrl === 'string' ? payload.baseUrl : getDefaultOllamaBaseUrl()
      writeAiConfig({ ollamaBaseUrl: baseUrl })
      return snapshot()
    }
  )
}
