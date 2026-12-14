import { app, safeStorage } from 'electron'
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'fs'
import { join } from 'path'
import { DEFAULT_GEMINI_MODEL } from '../ai/askAI'

export type AiSettingsConfig = {
  model: string
  provider: 'google'
}

function settingsDir(): string {
  return join(app.getPath('userData'), 'ai-settings')
}

function keyPath(): string {
  return join(settingsDir(), 'google.key')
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

export function setGoogleApiKey(raw: string): void {
  const key = raw.trim()
  if (!key) {
    clearGoogleApiKey()
    return
  }
  ensureDir()
  if (safeStorage.isEncryptionAvailable()) {
    writeFileSync(keyPath(), safeStorage.encryptString(key))
  } else {
    writeFileSync(keyPath(), Buffer.from(key, 'utf8'))
  }
}

export function getGoogleApiKey(): string | null {
  const path = keyPath()
  if (!existsSync(path)) return null
  try {
    const buf = readFileSync(path)
    if (!buf.length) return null
    if (safeStorage.isEncryptionAvailable()) {
      return safeStorage.decryptString(buf).trim() || null
    }
    return buf.toString('utf8').trim() || null
  } catch {
    return null
  }
}

export function hasGoogleApiKey(): boolean {
  return Boolean(getGoogleApiKey())
}

export function clearGoogleApiKey(): void {
  const path = keyPath()
  if (existsSync(path)) unlinkSync(path)
}

export function readAiConfig(): AiSettingsConfig {
  ensureDir()
  const path = configPath()
  if (!existsSync(path)) {
    return { model: DEFAULT_GEMINI_MODEL, provider: 'google' }
  }
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as Partial<AiSettingsConfig>
    return {
      model:
        typeof parsed.model === 'string' && parsed.model.trim()
          ? parsed.model.trim()
          : DEFAULT_GEMINI_MODEL,
      provider: 'google'
    }
  } catch {
    return { model: DEFAULT_GEMINI_MODEL, provider: 'google' }
  }
}

export function writeAiConfig(patch: Partial<AiSettingsConfig>): AiSettingsConfig {
  const next = { ...readAiConfig(), ...patch, provider: 'google' as const }
  if (typeof next.model === 'string') next.model = next.model.trim() || DEFAULT_GEMINI_MODEL
  ensureDir()
  writeFileSync(configPath(), JSON.stringify(next, null, 2), 'utf8')
  return next
}

export function getDefaultModel(): string {
  return DEFAULT_GEMINI_MODEL
}
