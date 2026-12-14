import { app } from 'electron'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { DEFAULT_OLLAMA_BASE_URL, DEFAULT_OLLAMA_MODEL } from '../ai/askAI'

export type AiSettingsConfig = {
  model: string
  ollamaBaseUrl: string
}

function settingsDir(): string {
  return join(app.getPath('userData'), 'ai-settings')
}

function configPath(): string {
  return join(settingsDir(), 'config.json')
}

function ensureDir(): void {
  const dir = settingsDir()
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
}

export function getAiSettingsDir(): string {
  ensureDir()
  return settingsDir()
}

export function readAiConfig(): AiSettingsConfig {
  ensureDir()
  const path = configPath()
  if (!existsSync(path)) {
    return { model: DEFAULT_OLLAMA_MODEL, ollamaBaseUrl: DEFAULT_OLLAMA_BASE_URL }
  }
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as Partial<AiSettingsConfig>
    return {
      model:
        typeof parsed.model === 'string' && parsed.model.trim()
          ? parsed.model.trim()
          : DEFAULT_OLLAMA_MODEL,
      ollamaBaseUrl:
        typeof parsed.ollamaBaseUrl === 'string' && parsed.ollamaBaseUrl.trim()
          ? parsed.ollamaBaseUrl.trim().replace(/\/$/, '')
          : DEFAULT_OLLAMA_BASE_URL
    }
  } catch {
    return { model: DEFAULT_OLLAMA_MODEL, ollamaBaseUrl: DEFAULT_OLLAMA_BASE_URL }
  }
}

export function writeAiConfig(patch: Partial<AiSettingsConfig>): AiSettingsConfig {
  const next = { ...readAiConfig(), ...patch }
  if (typeof next.model === 'string') next.model = next.model.trim() || DEFAULT_OLLAMA_MODEL
  if (typeof next.ollamaBaseUrl === 'string') {
    next.ollamaBaseUrl = next.ollamaBaseUrl.trim().replace(/\/$/, '') || DEFAULT_OLLAMA_BASE_URL
  }
  ensureDir()
  writeFileSync(configPath(), JSON.stringify(next, null, 2), 'utf8')
  return next
}

export function getDefaultModel(): string {
  return DEFAULT_OLLAMA_MODEL
}

export function getDefaultOllamaBaseUrl(): string {
  return DEFAULT_OLLAMA_BASE_URL
}
