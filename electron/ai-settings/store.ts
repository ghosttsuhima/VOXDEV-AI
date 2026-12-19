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
import { defaultAgentLabel, sanitizeAgentLabel } from './agentLabels'
import {
  deriveAgentLabels,
  findAgentById as findAgentByIdInList,
  findAgentByName as findAgentByNameInList,
  MAX_SAVED_AGENTS,
  newAgentId,
  normalizeSavedAgents,
  removeAgentFromList,
  upsertAgentInList,
  type SavedAgent
} from './agents'
import { pinSavedAgent, pinSavedAgents } from '../ai/agentModels'
import {
  ELEVENLABS_MODEL,
  ELEVENLABS_VOICE_PROVIDER,
  elevenLabsApiKey,
  elevenLabsVoiceId,
  isElevenLabsApiKey,
  resolveElevenLabsModel,
  resolveElevenLabsVoiceId,
  setElevenLabsEnvSearchRoots
} from '../ai/elevenlabsEnv'

export type { SavedAgent }
export { defaultAgentLabel, sanitizeAgentLabel, MAX_SAVED_AGENTS }
export type AgentLabels = Partial<Record<AiProvider, string>>

export type VoiceSettings = {
  /** Speak AI replies with ElevenLabs. */
  enabled: boolean
  /** TTS provider. Always ElevenLabs. */
  provider: typeof ELEVENLABS_VOICE_PROVIDER
  /** ElevenLabs voice id. */
  voiceId: string
  /** ElevenLabs model id. */
  model: string
}

export type AiSettingsConfig = {
  model: string
  provider: AiProvider
  /** @deprecated Prefer `agents` — kept as derived latest-name-per-provider. */
  agentLabels: AgentLabels
  /** Named agent entries (many per provider). Cap 50. Never auto-removed on save. */
  agents: SavedAgent[]
  activeAgentId: string | null
  voice: VoiceSettings
}

const ALL_PROVIDERS: AiProvider[] = ['groq', 'google', 'openrouter']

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

function migrateAgentsFromLabels(labels: AgentLabels): SavedAgent[] {
  const out: SavedAgent[] = []
  for (const provider of ALL_PROVIDERS) {
    const hasKey = hasProviderApiKey(provider)
    const custom = labels[provider]
    if (!hasKey && !custom) continue
    out.push({
      id: newAgentId(),
      name: getAgentLabel(provider, labels),
      provider
    })
  }
  return out.slice(0, MAX_SAVED_AGENTS)
}

export function resolveProviderFromAgentLabel(
  label: string,
  labels?: AgentLabels | null,
  agents?: SavedAgent[] | null
): AiProvider | null {
  const needle = label.trim().toLowerCase()
  if (!needle) return null
  const list = agents ?? null
  if (list) {
    const byName = findAgentByNameInList(list, label)
    if (byName) return byName.provider
  }
  const map = labels ?? null
  if (map) {
    const matches = ALL_PROVIDERS.filter(
      (provider) => getAgentLabel(provider, map).toLowerCase() === needle
    )
    if (matches.length === 1) return matches[0]
    if (matches.length > 1) {
      if (needle === 'meta' || needle.includes('muse') || needle.includes('openrouter')) {
        if (matches.includes('openrouter')) return 'openrouter'
      }
      return matches[0]
    }
  }
  if (needle === 'groq') return 'groq'
  if (needle === 'google' || needle === 'google gemini' || needle === 'gemini') return 'google'
  if (needle === 'openrouter' || needle === 'meta') return 'openrouter'
  return null
}

/** Resolve using the persisted agents list (for ask / IPC). */
export function resolveProviderFromSavedAgents(label: string): AiProvider | null {
  const config = readAiConfig()
  return resolveProviderFromAgentLabel(label, config.agentLabels, config.agents)
}

export function listSavedAgents(): SavedAgent[] {
  return readAiConfig().agents
}

export function getActiveAgent(): SavedAgent | null {
  const config = readAiConfig()
  if (config.activeAgentId) {
    const byId = findAgentByIdInList(config.agents, config.activeAgentId)
    if (byId) return byId
  }
  return config.agents[0] ?? null
}

export function findAgentByName(name: string): SavedAgent | null {
  return findAgentByNameInList(listSavedAgents(), name)
}

export function findAgentById(id: string): SavedAgent | null {
  return findAgentByIdInList(listSavedAgents(), id)
}

/** Upsert one named agent; never removes siblings. */
export function upsertSavedAgent(input: {
  name: string
  provider: AiProvider
  id?: string
}): { agents: SavedAgent[]; agent: SavedAgent; created: boolean } {
  const config = readAiConfig()
  const pinned = pinSavedAgent({
    id: input.id || '',
    name: input.name,
    provider: input.provider
  })
  const result = upsertAgentInList(config.agents, { ...input, model: pinned.model })
  const agents = pinSavedAgents(result.agents)
  writeAiConfig({
    agents,
    provider: input.provider,
    model: 'Auto',
    activeAgentId: result.agent.id,
    agentLabels: deriveAgentLabels(agents)
  })
  return { ...result, agents, agent: pinSavedAgent(result.agent) }
}

/** Explicit delete only — never called from Save. */
export function removeSavedAgent(id: string): SavedAgent[] {
  const config = readAiConfig()
  const agents = removeAgentFromList(config.agents, id)
  const activeAgentId =
    config.activeAgentId && agents.some((a) => a.id === config.activeAgentId)
      ? config.activeAgentId
      : (agents[0]?.id ?? null)
  writeAiConfig({
    agents,
    activeAgentId,
    agentLabels: deriveAgentLabels(agents)
  })
  return agents
}

function settingsDir(): string {
  return join(app.getPath('userData'), 'ai-settings')
}

function keyFileName(provider: AiProvider): string {
  if (provider === 'groq') return 'groq.key'
  if (provider === 'openrouter') return 'openrouter.key'
  return 'google.key'
}

/** Dedicated TTS slot — never overwrites chat `openrouter.key`. */
const VOICE_KEY_FILE = 'voice.key'

/** Dedicated ElevenLabs slot. Kept apart so an old OpenRouter voice key can stay for STT. */
const ELEVENLABS_KEY_FILE = 'elevenlabs.key'

/** Dedicated Deepgram STT slot — never overwrites chat provider keys. */
const DEEPGRAM_KEY_FILE = 'deepgram.key'

function keyPathFor(provider: AiProvider): string {
  return join(settingsDir(), keyFileName(provider))
}

function voiceKeyPath(): string {
  return join(settingsDir(), VOICE_KEY_FILE)
}

function elevenLabsKeyPath(): string {
  return join(settingsDir(), ELEVENLABS_KEY_FILE)
}

function deepgramKeyPath(): string {
  return join(settingsDir(), DEEPGRAM_KEY_FILE)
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
    const voiceExisting = readEncryptedKey(voiceKeyPath())
    if (voiceExisting) {
      try {
        writeEncryptedBytes(join(secretsDir, VOICE_KEY_FILE), voiceExisting)
      } catch {
        /* ignore */
      }
    }
    const deepgramExisting = readEncryptedKey(deepgramKeyPath())
    if (deepgramExisting) {
      try {
        writeEncryptedBytes(join(secretsDir, DEEPGRAM_KEY_FILE), deepgramExisting)
      } catch {
        /* ignore */
      }
    }
    const elevenExisting = readEncryptedKey(elevenLabsKeyPath())
    if (elevenExisting) {
      try {
        writeEncryptedBytes(join(secretsDir, ELEVENLABS_KEY_FILE), elevenExisting)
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

export function listKnownProjectRoots(): string[] {
  return readProjectRoots()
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

function projectVoiceKeyPath(projectRoot?: string | null): string | null {
  const dir = getProjectSecretsDir(projectRoot)
  if (!dir) return null
  return join(dir, VOICE_KEY_FILE)
}

function mirrorVoiceKeyToProjects(key: string): void {
  if (!safeStorage.isEncryptionAvailable()) return
  for (const root of readProjectRoots()) {
    try {
      registerProjectSecretsRoot(root)
      const path = projectVoiceKeyPath(root)
      if (!path) continue
      writeEncryptedBytes(path, key)
    } catch {
      /* ignore */
    }
  }
}

function clearMirroredVoiceKey(): void {
  for (const root of readProjectRoots()) {
    const path = projectVoiceKeyPath(root)
    if (path && existsSync(path)) {
      try {
        unlinkSync(path)
      } catch {
        /* ignore */
      }
    }
  }
}

function projectDeepgramKeyPath(projectRoot?: string | null): string | null {
  const dir = getProjectSecretsDir(projectRoot)
  if (!dir) return null
  return join(dir, DEEPGRAM_KEY_FILE)
}

function mirrorDeepgramKeyToProjects(key: string): void {
  if (!safeStorage.isEncryptionAvailable()) return
  for (const root of readProjectRoots()) {
    try {
      registerProjectSecretsRoot(root)
      const path = projectDeepgramKeyPath(root)
      if (!path) continue
      writeEncryptedBytes(path, key)
    } catch {
      /* ignore */
    }
  }
}

function clearMirroredDeepgramKey(): void {
  for (const root of readProjectRoots()) {
    const path = projectDeepgramKeyPath(root)
    if (path && existsSync(path)) {
      try {
        unlinkSync(path)
      } catch {
        /* ignore */
      }
    }
  }
}

/** Encrypted HeyGen Voice Turbo (OpenRouter) TTS key — separate from chat OpenRouter. */
export function setVoiceApiKey(raw: string): void {
  const key = raw.trim()
  if (!key) {
    clearVoiceApiKey()
    return
  }
  ensureDir()
  writeEncryptedBytes(voiceKeyPath(), key)
  mirrorVoiceKeyToProjects(key)
}

export function getVoiceApiKey(): string | null {
  const primary = readEncryptedKey(voiceKeyPath())
  if (primary) return primary
  for (const root of readProjectRoots()) {
    const path = projectVoiceKeyPath(root)
    if (!path) continue
    const mirrored = readEncryptedKey(path)
    if (mirrored) {
      ensureDir()
      writeEncryptedBytes(voiceKeyPath(), mirrored)
      return mirrored
    }
  }
  return null
}

export function hasVoiceApiKey(): boolean {
  return Boolean(getVoiceApiKey())
}

export function clearVoiceApiKey(): void {
  const path = voiceKeyPath()
  if (existsSync(path)) unlinkSync(path)
  clearMirroredVoiceKey()
}

/**
 * Prefer dedicated voice.key; fall back to chat openrouter.key so one OpenRouter
 * key can drive both chat and HeyGen TTS when the user has not set a voice slot.
 */
export function getVoiceTtsApiKey(): string | null {
  return getVoiceApiKey() || getProviderApiKey('openrouter')
}

function projectElevenLabsKeyPath(projectRoot?: string | null): string | null {
  const dir = getProjectSecretsDir(projectRoot)
  if (!dir) return null
  return join(dir, ELEVENLABS_KEY_FILE)
}

function mirrorElevenLabsKeyToProjects(key: string): void {
  if (!safeStorage.isEncryptionAvailable()) return
  for (const root of readProjectRoots()) {
    try {
      registerProjectSecretsRoot(root)
      const path = projectElevenLabsKeyPath(root)
      if (!path) continue
      writeEncryptedBytes(path, key)
    } catch {
      /* ignore */
    }
  }
}

export function setElevenLabsApiKey(raw: string): void {
  const key = raw.trim()
  if (!key || !isElevenLabsApiKey(key)) return
  ensureDir()
  writeEncryptedBytes(elevenLabsKeyPath(), key)
  mirrorElevenLabsKeyToProjects(key)
}

function readStoredElevenLabsKey(): string | null {
  const primary = readEncryptedKey(elevenLabsKeyPath())
  if (primary && isElevenLabsApiKey(primary)) return primary
  for (const root of readProjectRoots()) {
    const path = projectElevenLabsKeyPath(root)
    if (!path) continue
    const mirrored = readEncryptedKey(path)
    if (mirrored && isElevenLabsApiKey(mirrored)) {
      ensureDir()
      writeEncryptedBytes(elevenLabsKeyPath(), mirrored)
      return mirrored
    }
  }
  return null
}

/**
 * Return the ElevenLabs TTS key. If this worktree has no `.env`, import the key
 * from a known project root `.env` or a saved ElevenLabs voice key, then keep it
 * in encrypted settings so a later restart does not depend on that `.env`.
 */
export function getElevenLabsTtsKey(): string | null {
  setElevenLabsEnvSearchRoots(readProjectRoots())
  const stored = readStoredElevenLabsKey()
  if (stored) return stored
  const fromEnv = elevenLabsApiKey()?.trim() || ''
  if (fromEnv && isElevenLabsApiKey(fromEnv)) {
    setElevenLabsApiKey(fromEnv)
    return fromEnv
  }
  const voice = getVoiceApiKey()?.trim() || ''
  if (voice && isElevenLabsApiKey(voice)) {
    setElevenLabsApiKey(voice)
    return voice
  }
  return null
}

/** Encrypted Deepgram STT key. Separate from chat and ElevenLabs slots. */
export function setDeepgramApiKey(raw: string): void {
  const key = raw.trim()
  if (!key) {
    clearDeepgramApiKey()
    return
  }
  ensureDir()
  writeEncryptedBytes(deepgramKeyPath(), key)
  mirrorDeepgramKeyToProjects(key)
}

export function getDeepgramApiKey(): string | null {
  const primary = readEncryptedKey(deepgramKeyPath())
  if (primary) return primary
  for (const root of readProjectRoots()) {
    const path = projectDeepgramKeyPath(root)
    if (!path) continue
    const mirrored = readEncryptedKey(path)
    if (mirrored) {
      ensureDir()
      writeEncryptedBytes(deepgramKeyPath(), mirrored)
      return mirrored
    }
  }
  return null
}

export function hasDeepgramApiKey(): boolean {
  return Boolean(getDeepgramApiKey())
}

export function clearDeepgramApiKey(): void {
  const path = deepgramKeyPath()
  if (existsSync(path)) unlinkSync(path)
  clearMirroredDeepgramKey()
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

function defaultVoiceSettings(): VoiceSettings {
  return {
    enabled: true,
    provider: ELEVENLABS_VOICE_PROVIDER,
    voiceId: elevenLabsVoiceId(),
    model: ELEVENLABS_MODEL
  }
}

const DEFAULT_VOICE_SETTINGS: VoiceSettings = defaultVoiceSettings()

function normalizeVoiceSettings(raw: unknown): VoiceSettings {
  const defaults = defaultVoiceSettings()
  const source =
    raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  const voiceId = resolveElevenLabsVoiceId(
    typeof source.voiceId === 'string' ? source.voiceId : defaults.voiceId
  )
  const model = resolveElevenLabsModel(
    typeof source.model === 'string' ? source.model : defaults.model
  )
  return {
    enabled: source.enabled === false ? false : true,
    provider: ELEVENLABS_VOICE_PROVIDER,
    voiceId,
    model
  }
}

function emptyConfig(): AiSettingsConfig {
  return {
    model: DEFAULT_GROQ_MODEL,
    provider: DEFAULT_PROVIDER,
    agentLabels: {},
    agents: [],
    activeAgentId: null,
    voice: defaultVoiceSettings()
  }
}

export function readAiConfig(): AiSettingsConfig {
  ensureDir()
  const path = configPath()
  if (!existsSync(path)) return emptyConfig()
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as Partial<AiSettingsConfig> & {
      agentLabels?: unknown
      agents?: unknown
      activeAgentId?: unknown
      voice?: unknown
    }
    const provider = normalizeProvider(parsed.provider)
    const legacyLabels = normalizeAgentLabels(parsed.agentLabels)
    let agents = pinSavedAgents(normalizeSavedAgents(parsed.agents))
    if (!agents.length && (Object.keys(legacyLabels).length || ALL_PROVIDERS.some(hasProviderApiKey))) {
      agents = pinSavedAgents(migrateAgentsFromLabels(legacyLabels))
    }
    const agentLabels = deriveAgentLabels(agents)
    const voice = normalizeVoiceSettings(parsed.voice)
    const activeAgentId =
      parsed.activeAgentId === null
        ? null
        : typeof parsed.activeAgentId === 'string' && agents.some((a) => a.id === parsed.activeAgentId)
          ? parsed.activeAgentId
          : (agents[0]?.id ?? null)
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
    if (provider === 'openrouter' && model === 'meta/muse-ember-1.1:free') {
      model = 'meta/muse-ember-1.1'
    }
    if (
      !model ||
      model === 'Auto' ||
      findAgentByNameInList(agents, model) ||
      resolveProviderFromAgentLabel(model, agentLabels, agents) ||
      model === 'Groq' ||
      model === 'Google' ||
      model === 'OpenRouter'
    ) {
      model = 'Auto'
    }
    const rawAgents = Array.isArray(parsed.agents) ? parsed.agents : []
    const missingPins = agents.some((agent, index) => {
      const raw = rawAgents[index] as { model?: unknown } | undefined
      return !raw || raw.model !== agent.model
    })
    const rawVoice =
      parsed.voice && typeof parsed.voice === 'object' && !Array.isArray(parsed.voice)
        ? (parsed.voice as { voiceId?: unknown; model?: unknown; provider?: unknown; enabled?: unknown })
        : null
    const voiceMigrated =
      !rawVoice ||
      rawVoice.voiceId !== voice.voiceId ||
      rawVoice.model !== voice.model ||
      rawVoice.provider !== voice.provider ||
      rawVoice.enabled !== voice.enabled
    // Persist migration and verified model pins. Never drop saved agents.
    if (
      voiceMigrated ||
      ((!Array.isArray(parsed.agents) || !parsed.agents.length || missingPins) && agents.length)
    ) {
      writeFileSync(
        path,
        JSON.stringify({ provider, model, agentLabels, agents, activeAgentId, voice }, null, 2),
        'utf8'
      )
    }
    return { provider, model, agentLabels, agents, activeAgentId, voice }
  } catch {
    return emptyConfig()
  }
}

export function writeAiConfig(patch: Partial<AiSettingsConfig>): AiSettingsConfig {
  const current = readAiConfig()
  const provider = normalizeProvider(patch.provider ?? current.provider)
  const agents =
    patch.agents !== undefined ? pinSavedAgents(normalizeSavedAgents(patch.agents)) : current.agents
  const agentLabels =
    patch.agentLabels !== undefined
      ? normalizeAgentLabels(patch.agentLabels)
      : deriveAgentLabels(agents)
  const activeAgentId =
    patch.activeAgentId !== undefined
      ? patch.activeAgentId && agents.some((a) => a.id === patch.activeAgentId)
        ? patch.activeAgentId
        : patch.activeAgentId === null
          ? null
          : (agents[0]?.id ?? null)
      : current.activeAgentId && agents.some((a) => a.id === current.activeAgentId)
        ? current.activeAgentId
        : current.activeAgentId === null
          ? null
          : (agents[0]?.id ?? null)
  let model = typeof patch.model === 'string' ? patch.model.trim() : current.model
  if (
    !model ||
    model === 'Auto' ||
    findAgentByNameInList(agents, model) ||
    resolveProviderFromAgentLabel(model, agentLabels, agents) ||
    model === 'Groq' ||
    model === 'Google' ||
    model === 'OpenRouter'
  ) {
    model = 'Auto'
  }
  if (patch.provider && patch.provider !== current.provider && !patch.model) {
    model = 'Auto'
  }
  const voice =
    patch.voice !== undefined
      ? normalizeVoiceSettings(patch.voice)
      : current.voice || defaultVoiceSettings()
  const next: AiSettingsConfig = {
    provider,
    model,
    agentLabels: deriveAgentLabels(agents),
    agents,
    activeAgentId,
    voice
  }
  ensureDir()
  writeFileSync(configPath(), JSON.stringify(next, null, 2), 'utf8')
  return next
}

export function getVoiceSettings(): VoiceSettings {
  return readAiConfig().voice || defaultVoiceSettings()
}

/** Rewrite saved voice settings so a restart keeps ElevenLabs as the speaking voice. */
export function ensureElevenLabsVoiceDefaults(): VoiceSettings {
  const current = getVoiceSettings()
  return writeVoiceSettings({
    enabled: current.enabled !== false,
    provider: ELEVENLABS_VOICE_PROVIDER,
    voiceId: current.voiceId,
    model: current.model
  })
}

export function writeVoiceSettings(patch: Partial<VoiceSettings>): VoiceSettings {
  const current = getVoiceSettings()
  const next = normalizeVoiceSettings({ ...current, ...patch })
  writeAiConfig({ voice: next })
  return next
}

export { DEFAULT_VOICE_SETTINGS, ELEVENLABS_VOICE_PROVIDER }

/**
 * @deprecated Prefer upsertSavedAgent — kept so older callers upsert a named entry
 * instead of overwriting the only OpenRouter/Google/Groq slot.
 */
export function setProviderAgentLabel(provider: AiProvider, label: string): AgentLabels {
  upsertSavedAgent({ name: label, provider })
  return readAiConfig().agentLabels
}

/** Provider tabs available in Add API key (not the Agents list — that uses `agents[]`). */
export const UI_AGENT_PROVIDERS: AiProvider[] = ['groq', 'google', 'openrouter']

export function getDefaultModel(): string {
  return getDefaultModelForProvider(readAiConfig().provider)
}

export function getDefaultProvider(): AiProvider {
  return DEFAULT_PROVIDER
}

export { DEFAULT_GEMINI_MODEL, DEFAULT_GROQ_MODEL }
