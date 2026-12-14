import { app, safeStorage } from 'electron'
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'fs'
import { join } from 'path'

export type AiSettingsConfig = {
  model: string
}

const DEFAULT_MODEL = 'claude-sonnet-5-5'

function settingsDir(): string {
  return join(app.getPath('userData'), 'ai-settings')
}

function keyPath(): string {
  return join(settingsDir(), 'anthropic.key')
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

export function setAnthropicApiKey(raw: string): void {
  const key = raw.trim()
  if (!key) {
    clearAnthropicApiKey()
    return
  }
  ensureDir()
  if (safeStorage.isEncryptionAvailable()) {
    const encrypted = safeStorage.encryptString(key)
    writeFileSync(keyPath(), encrypted)
  } else {
    // Fallback for environments without OS keychain encryption.
    writeFileSync(keyPath(), Buffer.from(key, 'utf8'))
  }
}

export function getAnthropicApiKey(): string | null {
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

export function hasAnthropicApiKey(): boolean {
  return Boolean(getAnthropicApiKey())
}

export function clearAnthropicApiKey(): void {
  const path = keyPath()
  if (existsSync(path)) unlinkSync(path)
}

export function readAiConfig(): AiSettingsConfig {
  ensureDir()
  const path = configPath()
  if (!existsSync(path)) return { model: DEFAULT_MODEL }
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as Partial<AiSettingsConfig>
    return {
      model: typeof parsed.model === 'string' && parsed.model.trim() ? parsed.model.trim() : DEFAULT_MODEL
    }
  } catch {
    return { model: DEFAULT_MODEL }
  }
}

export function writeAiConfig(patch: Partial<AiSettingsConfig>): AiSettingsConfig {
  const next = { ...readAiConfig(), ...patch }
  if (typeof next.model === 'string') next.model = next.model.trim() || DEFAULT_MODEL
  ensureDir()
  writeFileSync(configPath(), JSON.stringify(next, null, 2), 'utf8')
  return next
}

export function getDefaultModel(): string {
  return DEFAULT_MODEL
}
