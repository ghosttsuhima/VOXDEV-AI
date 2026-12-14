import { app, safeStorage } from 'electron'
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'fs'
import { join, resolve } from 'path'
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

function keyFileName(provider: AiProvider): string {
  return provider === 'groq' ? 'groq.key' : 'google.key'
}

function keyPathFor(provider: AiProvider): string {
  return join(settingsDir(), keyFileName(provider))
}

function configPath(): string {
  return join(settingsDir(), 'config.json')
}

function projectRootsPath(): string {
  return join(settingsDir(), 'project-roots.json')
}

function ensureDir(): void {
  const dir = settingsDir()
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
}

export function getAiSettingsDir(): string {
  ensureDir()
  return settingsDir()
}

/** Project-local encrypted mirror (gitignored). Canonical store remains userData/ai-settings. */
export function getProjectSecretsDir(projectRoot?: string | null): string | null {
  const root = (projectRoot || getPreferredProjectRoot() || '').trim()
  if (!root) return null
  return join(resolve(root), '.voxdev', 'secrets')
}

function readProjectRoots(): string[] {
  ensureDir()
  const path = projectRootsPath()
  if (!existsSync(path)) return []
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as { roots?: unknown }
    if (!Array.isArray(parsed.roots)) return []
    return parsed.roots
      .filter((r): r is string => typeof r === 'string' && r.trim().length > 0)
      .map((r) => resolve(r.trim()))
  } catch {
    return []
  }
}

function writeProjectRoots(roots: string[]): void {
  ensureDir()
  const unique = [...new Set(roots.map((r) => resolve(r)))]
  writeFileSync(projectRootsPath(), JSON.stringify({ roots: unique }, null, 2), 'utf8')
}

export function registerProjectSecretsRoot(projectRoot: string): string | null {
  const root = resolve(projectRoot.trim())
  if (!root) return null
  const roots = readProjectRoots()
  if (!roots.includes(root)) {
    writeProjectRoots([root, ...roots].slice(0, 8))
  } else {
    writeProjectRoots([root, ...roots.filter((r) => r !== root)].slice(0, 8))
  }
  const secretsDir = join(root, '.voxdev', 'secrets')
  if (!existsSync(secretsDir)) mkdirSync(secretsDir, { recursive: true })
  // Local-only marker; folder must stay gitignored.
  const ignoreHint = join(root, '.voxdev', 'secrets', 'DO_NOT_COMMIT.txt')
  if (!existsSync(ignoreHint)) {
    writeFileSync(
      ignoreHint,
      [
        'VOXDEV encrypted API key mirror.',
        'These *.key files are machine-local (Electron safeStorage).',
        'Never commit this folder. Keep .voxdev/secrets/ in .gitignore.',
        'Canonical keys also live under app userData/ai-settings.',
        ''
      ].join('\n'),
      'utf8'
    )
  }
  // Mirror any already-saved userData keys into this project folder (encrypted only).
  if (safeStorage.isEncryptionAvailable()) {
    for (const provider of ['groq', 'google'] as AiProvider[]) {
      const existing = readEncryptedKey(keyPathFor(provider))
      if (!existing) continue
      const dest = join(secretsDir, keyFileName(provider))
      try {
        writeEncryptedBytes(dest, existing)
      } catch {
        /* ignore */
      }
    }
  }
  return secretsDir
}

export function getPreferredProjectRoot(): string | null {
  const roots = readProjectRoots()
  return roots[0] ?? null
}

function projectKeyPath(provider: AiProvider, projectRoot?: string | null): string | null {
  const dir = getProjectSecretsDir(projectRoot)
  if (!dir) return null
  return join(dir, keyFileName(provider))
}

function writeEncryptedBytes(path: string, key: string): void {
  const parent = join(path, '..')
  if (!existsSync(parent)) mkdirSync(parent, { recursive: true })
  if (safeStorage.isEncryptionAvailable()) {
    writeFileSync(path, safeStorage.encryptString(key))
    return
  }
  // Last resort: still not plaintext in repo paths — refuse project mirror without OS encryption.
  writeFileSync(path, Buffer.from(key, 'utf8'))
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

function mirrorKeyToProjects(provider: AiProvider, key: string): string[] {
  const written: string[] = []
  if (!safeStorage.isEncryptionAvailable()) return written
  for (const root of readProjectRoots()) {
    try {
      registerProjectSecretsRoot(root)
      const path = projectKeyPath(provider, root)
      if (!path) continue
      writeEncryptedBytes(path, key)
      written.push(path)
    } catch {
      /* ignore per-root failures */
    }
  }
  return written
}

function clearMirroredKey(provider: AiProvider): void {
  for (const root of readProjectRoots()) {
    const path = projectKeyPath(provider, root)
    if (path && existsSync(path)) {
      try {
        unlinkSync(path)
      } catch {
        /* ignore */
      }
    }
  }
}

/** Writes only this provider's key file. Never deletes or overwrites the other provider. */
export function setProviderApiKey(provider: AiProvider, raw: string): void {
  const key = raw.trim()
  if (!key) {
    clearProviderApiKey(provider)
    return
  }
  ensureDir()
  writeEncryptedBytes(keyPathFor(provider), key)
  mirrorKeyToProjects(provider, key)
}

export function getProviderApiKey(provider: AiProvider): string | null {
  const primary = readEncryptedKey(keyPathFor(provider))
  if (primary) return primary
  for (const root of readProjectRoots()) {
    const path = projectKeyPath(provider, root)
    if (!path) continue
    const mirrored = readEncryptedKey(path)
    if (mirrored) {
      // Hydrate canonical userData store from project mirror.
      ensureDir()
      writeEncryptedBytes(keyPathFor(provider), mirrored)
      return mirrored
    }
  }
  return null
}

export function hasProviderApiKey(provider: AiProvider): boolean {
  return Boolean(getProviderApiKey(provider))
}

/** Clears only this provider's key file. Sibling provider keys are left intact. */
export function clearProviderApiKey(provider: AiProvider): void {
  const path = keyPathFor(provider)
  if (existsSync(path)) unlinkSync(path)
  clearMirroredKey(provider)
}

export function getSecretsLocations(): {
  userDataDir: string
  projectSecretsDir: string | null
  projectRoot: string | null
} {
  const projectRoot = getPreferredProjectRoot()
  return {
    userDataDir: getAiSettingsDir(),
    projectSecretsDir: getProjectSecretsDir(projectRoot),
    projectRoot
  }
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
    if (provider === 'groq' && (model === 'llama-3.3-70b-versatile' || model === 'llama-3.1-8b-instant')) {
      model = DEFAULT_GROQ_MODEL
    }
    if (
      provider === 'google' &&
      (model === 'gemini-2.0-flash' ||
        model === 'gemini-2.5-flash' ||
        model === 'gemini-3.8-flash')
    ) {
      model = DEFAULT_GEMINI_MODEL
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
  // UI agent names collapse to Auto; main process routes to provider defaults at ask time.
  if (!model || model === 'Groq' || model === 'Google' || model === 'Auto') {
    model = 'Auto'
  }
  if (patch.provider && patch.provider !== current.provider && !patch.model) {
    model = 'Auto'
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
