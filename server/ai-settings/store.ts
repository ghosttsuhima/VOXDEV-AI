import { app, safeStorage } from 'electron'
import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'fs'
import { join, resolve } from 'path'
import {
  DEFAULT_GEMINI_MODEL,
  DEFAULT_GROQ_MODEL,
  DEFAULT_OPENROUTER_MODEL,
  DEFAULT_PROVIDER,
  getDefaultModelForProvider,
  type AiProvider
} from '../ai/askAI'
import { ELEVENLABS_MODEL, elevenLabsVoiceId, resolveElevenLabsVoiceId } from '../ai/elevenlabsEnv'
import { defaultAgentLabel, sanitizeAgentLabel } from './agentLabels'
import { BUILTIN_AGENTS } from '../ai/builtinAgents'
import { TEAM_KEY, teamApiConfigured, teamProviderReady } from '../ai/teamApi'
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

export type { SavedAgent }
export { defaultAgentLabel, sanitizeAgentLabel, MAX_SAVED_AGENTS }
export type AgentLabels = Partial<Record<AiProvider, string>>

export type VoiceSettings = {
  /** Speak AI replies with ElevenLabs. */
  enabled: boolean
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

const ALL_PROVIDERS: AiProvider[] = ['groq', 'google', 'openrouter', 'nvidia']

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
  if (needle === 'nvidia' || needle === 'nvidia build' || needle === 'nim') return 'nvidia'
  return null
}

/** Resolve using the persisted agents list (for ask / IPC). */
export function resolveProviderFromSavedAgents(label: string): AiProvider | null {
  const config = readAiConfig()
  return resolveProviderFromAgentLabel(label, config.agentLabels, config.agents)
}

export function listSavedAgents(): SavedAgent[] {
  return ensureBuiltinAgents()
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
  model?: string
}): { agents: SavedAgent[]; agent: SavedAgent; created: boolean } {
  const config = readAiConfig()
  const result = upsertAgentInList(config.agents, input)
  writeAiConfig({
    agents: result.agents,
    provider: input.provider,
    model: 'Auto',
    activeAgentId: result.agent.id,
    agentLabels: deriveAgentLabels(result.agents)
  })
  return result
}

let ensuringBuiltinAgents = false

/** Add built-in agents when their provider key exists. Does not change the active agent. */
export function ensureBuiltinAgents(): SavedAgent[] {
  if (ensuringBuiltinAgents) return readAiConfig().agents
  ensuringBuiltinAgents = true
  try {
    const config = readAiConfig()
    let agents = config.agents
    let changed = false
    for (const builtin of BUILTIN_AGENTS) {
      if (!hasProviderApiKey(builtin.provider) && !teamProviderReady(builtin.provider)) continue
      const existing = agents.find(
        (agent) =>
          agent.name.toLowerCase() === builtin.name.toLowerCase() || agent.model === builtin.model
      )
      if (existing?.model === builtin.model && existing.provider === builtin.provider) continue
      const result = upsertAgentInList(agents, {
        id: existing?.id,
        name: builtin.name,
        provider: builtin.provider,
        model: builtin.model
      })
      agents = result.agents
      changed = true
    }
    if (changed) {
      writeAiConfig({
        agents,
        activeAgentId: config.activeAgentId,
        agentLabels: deriveAgentLabels(agents)
      })
    }
    syncAgentKeyFiles()
    return agents
  } finally {
    ensuringBuiltinAgents = false
  }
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
  if (provider === 'nvidia') return 'nvidia.key'
  return 'google.key'
}

/** Dedicated TTS slot — never overwrites chat `openrouter.key`. */
const VOICE_KEY_FILE = 'voice.key'
const ELEVENLABS_KEY_FILE = 'elevenlabs.key'
const SERPER_KEY_FILE = 'serper.key'
const AGENT_KEYS_DIR = 'agent-keys'

/** Windows-safe file name from the agent name. */
export function agentKeyFileName(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-')
    .replace(/\s+/g, ' ')
    .slice(0, 80)
  return `${cleaned || 'agent'}.key`
}

function agentKeysDir(): string {
  return join(settingsDir(), AGENT_KEYS_DIR)
}

function agentKeyPath(name: string): string {
  return join(agentKeysDir(), agentKeyFileName(name))
}

function projectAgentKeyPath(name: string, projectRoot?: string | null): string | null {
  const dir = getProjectSecretsDir(projectRoot)
  if (!dir) return null
  return join(dir, AGENT_KEYS_DIR, agentKeyFileName(name))
}

function readAgentsFromDisk(): SavedAgent[] {
  const path = configPath()
  if (!existsSync(path)) return []
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as { agents?: unknown }
    return normalizeSavedAgents(parsed.agents)
  } catch {
    return []
  }
}

function keyPathFor(provider: AiProvider): string {
  return join(settingsDir(), keyFileName(provider))
}

function voiceKeyPath(): string {
  return join(settingsDir(), VOICE_KEY_FILE)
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
    const serperExisting = readEncryptedKey(serperKeyPath())
    if (serperExisting) {
      try {
        writeEncryptedBytes(join(secretsDir, SERPER_KEY_FILE), serperExisting)
      } catch {
        /* ignore */
      }
    }
    const agentDir = agentKeysDir()
    if (existsSync(agentDir)) {
      const mirrorDir = join(secretsDir, AGENT_KEYS_DIR)
      if (!existsSync(mirrorDir)) mkdirSync(mirrorDir, { recursive: true })
      for (const file of readdirSync(agentDir)) {
        if (!file.endsWith('.key')) continue
        const existing = readEncryptedKey(join(agentDir, file))
        if (!existing) continue
        try {
          writeEncryptedBytes(join(mirrorDir, file), existing)
        } catch {
          /* ignore */
        }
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

/** Optional encrypted ElevenLabs key. Speech prefers ELEVENLABS_API_KEY in .env. */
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

/** Saved ElevenLabs key file. Speech used to ignore this and only read `.env`. */
export function getElevenLabsFileKey(): string | null {
  const primary = readEncryptedKey(join(settingsDir(), ELEVENLABS_KEY_FILE))
  if (primary) return primary
  for (const root of readProjectRoots()) {
    const dir = getProjectSecretsDir(root)
    if (!dir) continue
    const mirrored = readEncryptedKey(join(dir, ELEVENLABS_KEY_FILE))
    if (mirrored) return mirrored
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

/** Saved voice slot only. ElevenLabs speech reads ELEVENLABS_API_KEY from .env. */
export function getVoiceTtsApiKey(): string | null {
  return getVoiceApiKey()
}

function serperKeyPath(): string {
  return join(settingsDir(), SERPER_KEY_FILE)
}

function projectSerperKeyPath(projectRoot?: string | null): string | null {
  const dir = getProjectSecretsDir(projectRoot)
  if (!dir) return null
  return join(dir, SERPER_KEY_FILE)
}

function envSerperApiKey(): string | null {
  const direct = process.env.SERPER_API_KEY?.trim()
  if (direct) return direct
  const files = [join(process.cwd(), '.env'), join(__dirname, '../../.env')]
  for (const file of files) {
    if (!existsSync(file)) continue
    const text = readFileSync(file, 'utf8')
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim()
      if (!trimmed || trimmed.startsWith('#')) continue
      const eq = trimmed.indexOf('=')
      if (eq < 0) continue
      if (trimmed.slice(0, eq).trim() !== 'SERPER_API_KEY') continue
      let value = trimmed.slice(eq + 1).trim()
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1).trim()
      }
      if (value) return value
    }
  }
  return null
}

function mirrorSerperKeyToProjects(key: string): void {
  if (!safeStorage.isEncryptionAvailable()) return
  for (const root of readProjectRoots()) {
    try {
      registerProjectSecretsRoot(root)
      const path = projectSerperKeyPath(root)
      if (!path) continue
      writeEncryptedBytes(path, key)
    } catch {
      /* ignore */
    }
  }
}

function clearMirroredSerperKey(): void {
  for (const root of readProjectRoots()) {
    const path = projectSerperKeyPath(root)
    if (path && existsSync(path)) {
      try {
        unlinkSync(path)
      } catch {
        /* ignore */
      }
    }
  }
}

export function setSerperApiKey(raw: string): void {
  const key = raw.trim()
  if (!key) {
    clearSerperApiKey()
    return
  }
  ensureDir()
  writeEncryptedBytes(serperKeyPath(), key)
  mirrorSerperKeyToProjects(key)
}

export function getSerperApiKey(): string | null {
  const primary = readEncryptedKey(serperKeyPath())
  if (primary) return primary
  for (const root of readProjectRoots()) {
    const path = projectSerperKeyPath(root)
    if (!path) continue
    const mirrored = readEncryptedKey(path)
    if (mirrored) {
      ensureDir()
      writeEncryptedBytes(serperKeyPath(), mirrored)
      return mirrored
    }
  }
  return envSerperApiKey()
}

export function hasSerperApiKey(): boolean {
  return Boolean(getSerperApiKey())
}

export function clearSerperApiKey(): void {
  const path = serperKeyPath()
  if (existsSync(path)) unlinkSync(path)
  clearMirroredSerperKey()
}

function mirrorAgentKeyToProjects(name: string, key: string): void {
  if (!safeStorage.isEncryptionAvailable()) return
  for (const root of readProjectRoots()) {
    try {
      registerProjectSecretsRoot(root)
      const path = projectAgentKeyPath(name, root)
      if (!path) continue
      writeEncryptedBytes(path, key)
    } catch {
      /* ignore per-root failures */
    }
  }
}

function clearMirroredAgentKey(name: string): void {
  for (const root of readProjectRoots()) {
    const path = projectAgentKeyPath(name, root)
    if (path && existsSync(path)) {
      try {
        unlinkSync(path)
      } catch {
        /* ignore */
      }
    }
  }
}

/** Writes one encrypted key file named after the agent. */
export function setAgentApiKey(agentName: string, raw: string): void {
  const name = agentName.trim()
  const key = raw.trim()
  if (!name) return
  if (!key) {
    clearAgentApiKey(name)
    return
  }
  ensureDir()
  if (!existsSync(agentKeysDir())) mkdirSync(agentKeysDir(), { recursive: true })
  writeEncryptedBytes(agentKeyPath(name), key)
  mirrorAgentKeyToProjects(name, key)
}

export function getAgentApiKey(agentName: string): string | null {
  const name = agentName.trim()
  if (!name) return null
  const primary = readEncryptedKey(agentKeyPath(name))
  if (primary) return primary
  for (const root of readProjectRoots()) {
    const path = projectAgentKeyPath(name, root)
    if (!path) continue
    const mirrored = readEncryptedKey(path)
    if (mirrored) {
      ensureDir()
      if (!existsSync(agentKeysDir())) mkdirSync(agentKeysDir(), { recursive: true })
      writeEncryptedBytes(agentKeyPath(name), mirrored)
      return mirrored
    }
  }
  return null
}

export function clearAgentApiKey(agentName: string): void {
  const name = agentName.trim()
  if (!name) return
  const path = agentKeyPath(name)
  if (existsSync(path)) unlinkSync(path)
  clearMirroredAgentKey(name)
}

/** Agent file first, then the provider fallback file. Team API uses a local placeholder, never a real key. */
export function getApiKeyForAgent(agent: { name: string; provider: AiProvider }): string | null {
  const local = getAgentApiKey(agent.name) || getProviderApiKey(agent.provider)
  if (local) return local
  if (teamProviderReady(agent.provider)) return TEAM_KEY
  return null
}

/** Copy each provider key into agent-named files that do not already have a key. */
export function syncAgentKeyFiles(): void {
  ensureDir()
  if (!existsSync(agentKeysDir())) mkdirSync(agentKeysDir(), { recursive: true })
  for (const agent of readAgentsFromDisk()) {
    if (getAgentApiKey(agent.name)) continue
    const providerKey = getProviderApiKey(agent.provider)
    if (!providerKey) continue
    setAgentApiKey(agent.name, providerKey)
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
  for (const agent of readAgentsFromDisk()) {
    if (agent.provider !== provider) continue
    if (getAgentApiKey(agent.name)) continue
    setAgentApiKey(agent.name, key)
  }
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
  for (const agent of readAgentsFromDisk()) {
    if (agent.provider !== provider) continue
    const agentKey = getAgentApiKey(agent.name)
    if (agentKey) return agentKey
  }
  return null
}

export function hasProviderApiKey(provider: AiProvider): boolean {
  return Boolean(getProviderApiKey(provider)) || teamProviderReady(provider)
}

export function usingTeamApi(): boolean {
  return teamApiConfigured() && !ALL_PROVIDERS.some((provider) => Boolean(getProviderApiKey(provider)))
}

/** Clears only this provider's key file. Sibling provider keys are left intact. */
export function clearProviderApiKey(provider: AiProvider): void {
  const path = keyPathFor(provider)
  if (existsSync(path)) unlinkSync(path)
  clearMirroredKey(provider)
  for (const agent of readAgentsFromDisk()) {
    if (agent.provider === provider) clearAgentApiKey(agent.name)
  }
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
  if (value === 'nvidia') return 'nvidia'
  return 'groq'
}

const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
  enabled: true,
  voiceId: elevenLabsVoiceId(),
  model: ELEVENLABS_MODEL
}

function normalizeVoiceSettings(raw: unknown): VoiceSettings {
  const source =
    raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  const voiceId = resolveElevenLabsVoiceId(
    typeof source.voiceId === 'string' ? source.voiceId : DEFAULT_VOICE_SETTINGS.voiceId
  )
  const rawModel = typeof source.model === 'string' ? source.model.trim() : ''
  const model = rawModel || DEFAULT_VOICE_SETTINGS.model
  return {
    enabled: source.enabled === false ? false : true,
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
    voice: { ...DEFAULT_VOICE_SETTINGS }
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
    let agents = normalizeSavedAgents(parsed.agents)
    if (!agents.length && (Object.keys(legacyLabels).length || ALL_PROVIDERS.some(hasProviderApiKey))) {
      agents = migrateAgentsFromLabels(legacyLabels)
    }
    const agentLabels = deriveAgentLabels(agents)
    const voice = normalizeVoiceSettings(parsed.voice)
    const activeAgentId =
      typeof parsed.activeAgentId === 'string' && agents.some((a) => a.id === parsed.activeAgentId)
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
    if (
      provider === 'openrouter' &&
      (model === 'meta/muse-ember-1.1:free' || model === 'meta/muse-ember-1.1')
    ) {
      model = DEFAULT_OPENROUTER_MODEL
    }
    const droppedOllamaModel = Array.isArray(parsed.agents)
      ? parsed.agents.some((item) => {
          if (!item || typeof item !== 'object') return false
          const row = item as Record<string, unknown>
          return row.provider === 'ollama' && typeof row.model === 'string' && row.model.trim() === model
        })
      : false
    if (
      !model ||
      model === 'Auto' ||
      droppedOllamaModel ||
      (parsed.provider as string) === 'ollama' ||
      findAgentByNameInList(agents, model) ||
      resolveProviderFromAgentLabel(model, agentLabels, agents) ||
      model === 'Groq' ||
      model === 'Google' ||
      model === 'OpenRouter' ||
      model === 'Ollama'
    ) {
      model = 'Auto'
    }
    const rawAgentCount = Array.isArray(parsed.agents) ? parsed.agents.length : 0
    // Persist migration once so agents[] is on disk, and drop removed Ollama agents.
    if (
      !Array.isArray(parsed.agents) ||
      !parsed.agents.length ||
      rawAgentCount !== agents.length ||
      (parsed.provider as string) === 'ollama'
    ) {
      if (agents.length) {
        writeFileSync(
          path,
          JSON.stringify({ provider, model, agentLabels, agents, activeAgentId, voice }, null, 2),
          'utf8'
        )
      }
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
    patch.agents !== undefined ? normalizeSavedAgents(patch.agents) : current.agents
  const agentLabels =
    patch.agentLabels !== undefined
      ? normalizeAgentLabels(patch.agentLabels)
      : deriveAgentLabels(agents)
  const activeAgentId =
    patch.activeAgentId !== undefined
      ? patch.activeAgentId && agents.some((a) => a.id === patch.activeAgentId)
        ? patch.activeAgentId
        : (agents[0]?.id ?? null)
      : current.activeAgentId && agents.some((a) => a.id === current.activeAgentId)
        ? current.activeAgentId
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
      : current.voice || { ...DEFAULT_VOICE_SETTINGS }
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
  return readAiConfig().voice || { ...DEFAULT_VOICE_SETTINGS }
}

export function writeVoiceSettings(patch: Partial<VoiceSettings>): VoiceSettings {
  const current = getVoiceSettings()
  const next = normalizeVoiceSettings({ ...current, ...patch })
  writeAiConfig({ voice: next })
  return next
}

export { DEFAULT_VOICE_SETTINGS }

/**
 * @deprecated Prefer upsertSavedAgent — kept so older callers upsert a named entry
 * instead of overwriting the only OpenRouter/Google/Groq slot.
 */
export function setProviderAgentLabel(provider: AiProvider, label: string): AgentLabels {
  upsertSavedAgent({ name: label, provider })
  return readAiConfig().agentLabels
}

/** Provider tabs available in Add API key (not the Agents list — that uses `agents[]`). */
export const UI_AGENT_PROVIDERS: AiProvider[] = ['groq', 'google', 'openrouter', 'nvidia']

export function getDefaultModel(): string {
  return getDefaultModelForProvider(readAiConfig().provider)
}

export function getDefaultProvider(): AiProvider {
  return DEFAULT_PROVIDER
}

export { DEFAULT_GEMINI_MODEL, DEFAULT_GROQ_MODEL }
