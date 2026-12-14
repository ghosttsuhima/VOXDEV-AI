import { app, safeStorage } from 'electron'
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'fs'
import { join } from 'path'
import {
  DEFAULT_GEMINI_MODEL,
  DEFAULT_GROQ_MODEL,
  DEFAULT_PROVIDER,
  getDefaultModelForProvider,
  type AiProvider
} from '../ai/askAI'

export type AiSettingsConfig = {
  model: string
  provider: AiProvider
}

function settingsDir(): string {
  return join(app.getPath('userData'), 'ai-settings')
}

function keyPathFor(provider: AiProvider): string {
  return join(settingsDir(), provider === 'groq' ? 'groq.key' : 'google.key')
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

function writeEncryptedKey(path: string, key: string): void {
  ensureDir()
  if (safeStorage.isEncryptionAvailable()) {
    writeFileSync(path, safeStorage.encryptString(key))
  } else {
    writeFileSync(path, Buffer.from(key, 'utf8'))
  }
}

function readEncryptedKey(path: string): string | null {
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

export function setProviderApiKey(provider: AiProvider, raw: string): void {
  const key = raw.trim()
  if (!key) {
    clearProviderApiKey(provider)
    return
  }
  writeEncryptedKey(keyPathFor(provider), key)
}

export function getProviderApiKey(provider: AiProvider): string | null {
  return readEncryptedKey(keyPathFor(provider))
}

export function hasProviderApiKey(provider: AiProvider): boolean {
  return Boolean(getProviderApiKey(provider))
}

export function clearProviderApiKey(provider: AiProvider): void {
  const path = keyPathFor(provider)
  if (existsSync(path)) unlinkSync(path)
}

/** @deprecated use setProviderApiKey('google', …) */
export function setGoogleApiKey(raw: string): void {
  setProviderApiKey('google', raw)
}
export function getGoogleApiKey(): string | null {
  return getProviderApiKey('google')
}
export function hasGoogleApiKey(): boolean {
  return hasProviderApiKey('google')
}
export function clearGoogleApiKey(): void {
  clearProviderApiKey('google')
}

function normalizeProvider(value: unknown): AiProvider {
  return value === 'google' ? 'google' : 'groq'
}

export function readAiConfig(): AiSettingsConfig {
  ensureDir()
  const path = configPath()
  if (!existsSync(path)) {
    return { model: DEFAULT_GROQ_MODEL, provider: DEFAULT_PROVIDER }
  }
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as Partial<AiSettingsConfig>
    const provider = normalizeProvider(parsed.provider)
    const fallback = getDefaultModelForProvider(provider)
    let model =
      typeof parsed.model === 'string' && parsed.model.trim() ? parsed.model.trim() : fallback
    // Retired Groq free/dev models → current default
    if (provider === 'groq' && (model === 'llama-3.3-70b-versatile' || model === 'llama-3.1-8b-instant')) {
      model = DEFAULT_GROQ_MODEL
    }
    return { provider, model }
  } catch {
    return { model: DEFAULT_GROQ_MODEL, provider: DEFAULT_PROVIDER }
  }
}

export function writeAiConfig(patch: Partial<AiSettingsConfig>): AiSettingsConfig {
  const current = readAiConfig()
  const provider = normalizeProvider(patch.provider ?? current.provider)
  let model = typeof patch.model === 'string' ? patch.model.trim() : current.model
  // If switching provider and model looks like the other family, reset default.
  if (patch.provider && patch.provider !== current.provider && !patch.model) {
    model = getDefaultModelForProvider(provider)
  } else if (!model) {
    model = getDefaultModelForProvider(provider)
  }
  const next: AiSettingsConfig = { provider, model }
  ensureDir()
  writeFileSync(configPath(), JSON.stringify(next, null, 2), 'utf8')
  return next
}

export function getDefaultModel(): string {
  return getDefaultModelForProvider(readAiConfig().provider)
}

export function getDefaultProvider(): AiProvider {
  return DEFAULT_PROVIDER
}

export { DEFAULT_GEMINI_MODEL, DEFAULT_GROQ_MODEL }
