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

export type AgentLabels = Partial<Record<AiProvider, string>>

export type AiSettingsConfig = {
  model: string
  provider: AiProvider
  /** Custom display names for composer agents (per provider key). */
  agentLabels: AgentLabels
}

const ALL_PROVIDERS: AiProvider[] = ['groq', 'google', 'openrouter']

export function defaultAgentLabel(provider: AiProvider): string {
  if (provider === 'google') return 'Google'
  if (provider === 'openrouter') return 'OpenRouter'
  return 'Groq'
}

export function sanitizeAgentLabel(raw: unknown, fallback: string): string {
  const value = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : ''
  if (!value) return fallback
  // Keep short UI-friendly names; strip control chars.
  return value.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 40) || fallback
}

function normalizeAgentLabels(raw: unknown): AgentLabels {
  const source =
    raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  const out: AgentLabels = {}
  for (const provider of ALL_PROVIDERS) {
    const fallback = defaultAgentLabel(provider)
    const next = sanitizeAgentLabel(source[provider], fallback)
    if (next !== fallback) out[provider] = next
  }
  return out
}

export function getAgentLabel(provider: AiProvider, labels?: AgentLabels | null): string {
  const custom = labels?.[provider]
  if (typeof custom === 'string' && custom.trim()) {
    return sanitizeAgentLabel(custom, defaultAgentLabel(provider))
  }
  return defaultAgentLabel(provider)
}

export function resolveProviderFromAgentLabel(
  label: string,
  labels?: AgentLabels | null
): AiProvider | null {
  const needle = label.trim().toLowerCase()
  if (!needle) return null
  const map = labels ?? readAiConfig().agentLabels
  const matches = ALL_PROVIDERS.filter(
    (provider) => getAgentLabel(provider, map).toLowerCase() === needle
  )
  if (matches.length === 1) return matches[0]
  if (matches.length > 1) {
    // Prefer the slot that actually has a key; Meta/muse names lean OpenRouter.
    const withKey = matches.find((p) => hasProviderApiKey(p))
    if (withKey) return withKey
    if (needle === 'meta' || needle.includes('muse') || needle.includes('openrouter')) {
      if (matches.includes('openrouter')) return 'openrouter'
    }
    return matches[0]
  }
  if (needle === 'groq') return 'groq'
  if (needle === 'google' || needle === 'google gemini' || needle === 'gemini') return 'google'
  if (needle === 'openrouter' || needle === 'meta') return 'openrouter'
  return null
}

function settingsDir(): string {
  return join(app.getPath('userData'), 'ai-settings')
}

function keyFileName(provider: AiProvider): string {
  if (provider === 'groq') return 'groq.key'
  if (provider === 'openrouter') return 'openrouter.key'
  return 'google.key'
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
    for (const provider of ALL_PROVIDERS) {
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
  if (value === 'google') return 'google'
  if (value === 'openrouter') return 'openrouter'
  return 'groq'
}

export function readAiConfig(): AiSettingsConfig {
  ensureDir()
  const path = configPath()
  if (!existsSync(path)) {
    return { model: DEFAULT_GROQ_MODEL, provider: DEFAULT_PROVIDER, agentLabels: {} }
  }
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as Partial<AiSettingsConfig> & {
      agentLabels?: unknown
    }
    const provider = normalizeProvider(parsed.provider)
    const agentLabels = normalizeAgentLabels(parsed.agentLabels)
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
    // Composer agent labels (default or custom) are not real model ids.
    if (
      !model ||
      model === 'Auto' ||
      resolveProviderFromAgentLabel(model, agentLabels) ||
      model === 'Groq' ||
      model === 'Google' ||
      model === 'OpenRouter'
    ) {
      model = 'Auto'
    }
    return { provider, model, agentLabels }
  } catch {
    return { model: DEFAULT_GROQ_MODEL, provider: DEFAULT_PROVIDER, agentLabels: {} }
  }
}

export function writeAiConfig(patch: Partial<AiSettingsConfig>): AiSettingsConfig {
  const current = readAiConfig()
  const provider = normalizeProvider(patch.provider ?? current.provider)
  // When agentLabels is provided, it is the full custom-label map (already normalized).
  // Do not re-merge with current — that would resurrect deleted sibling labels.
  const agentLabels =
    patch.agentLabels !== undefined ? normalizeAgentLabels(patch.agentLabels) : current.agentLabels
  let model = typeof patch.model === 'string' ? patch.model.trim() : current.model
  // UI agent names (default or custom) collapse to Auto; main routes defaults at ask time.
  if (
    !model ||
    model === 'Auto' ||
    resolveProviderFromAgentLabel(model, agentLabels) ||
    model === 'Groq' ||
    model === 'Google' ||
    model === 'OpenRouter'
  ) {
    model = 'Auto'
  }
  if (patch.provider && patch.provider !== current.provider && !patch.model) {
    model = 'Auto'
  }
  const next: AiSettingsConfig = { provider, model, agentLabels }
  ensureDir()
  writeFileSync(configPath(), JSON.stringify(next, null, 2), 'utf8')
  return next
}

/** Sets display name for one provider; leaves sibling labels and keys intact. */
export function setProviderAgentLabel(provider: AiProvider, label: string): AgentLabels {
  const fallback = defaultAgentLabel(provider)
  const next = sanitizeAgentLabel(label, fallback)
  const current = readAiConfig().agentLabels
  // Copy siblings explicitly — never rebuild from a single provider.
  const agentLabels: AgentLabels = { ...current }
  if (next === fallback) delete agentLabels[provider]
  else agentLabels[provider] = next
  // Pass the full map so writeAiConfig does not resurrect a deleted label via merge.
  writeAiConfig({ agentLabels })
  return readAiConfig().agentLabels
}

/** UI-facing providers that always appear in the Agents list. */
export const UI_AGENT_PROVIDERS: AiProvider[] = ['groq', 'google', 'openrouter']

export function getDefaultModel(): string {
  return getDefaultModelForProvider(readAiConfig().provider)
}

export function getDefaultProvider(): AiProvider {
  return DEFAULT_PROVIDER
}

export { DEFAULT_GEMINI_MODEL, DEFAULT_GROQ_MODEL }
