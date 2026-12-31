import { existsSync, readFileSync } from 'fs'
import { join } from 'path'
import type { AiProvider } from './askAI'

export const TEAM_KEY = 'voxdev-team'

type TeamStatus = {
  ok: boolean
  url: string
  providers: Record<AiProvider, boolean>
  agents: Array<{ name: string; provider: AiProvider; model: string; role: string }>
  voice: boolean
}

const EMPTY_PROVIDERS: Record<AiProvider, boolean> = {
  groq: false,
  google: false,
  openrouter: false,
  nvidia: false
}

let cached: TeamStatus = {
  ok: false,
  url: '',
  providers: { ...EMPTY_PROVIDERS },
  agents: [],
  voice: false
}
let cachedAt = 0

function envFileValue(name: string): string {
  const direct = process.env[name]?.trim()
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
      if (trimmed.slice(0, eq).trim() !== name) continue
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
  return ''
}

function readJsonFile(path: string): Record<string, unknown> {
  if (!existsSync(path)) return {}
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8')) as unknown
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

function localTeamFile(): Record<string, unknown> {
  return readJsonFile(join(process.cwd(), '.team-api.local.json'))
}

function publicTeamFile(): Record<string, unknown> {
  return readJsonFile(join(process.cwd(), 'team-api.json'))
}

export function teamApiUrl(): string {
  const fromEnv = envFileValue('VOXDEV_TEAM_API_URL')
  if (fromEnv) return fromEnv.replace(/\/$/, '')
  const local = localTeamFile().url
  if (typeof local === 'string' && local.trim()) return local.trim().replace(/\/$/, '')
  const pub = publicTeamFile().url
  if (typeof pub === 'string' && pub.trim()) return pub.trim().replace(/\/$/, '')
  return ''
}

export function teamApiToken(): string {
  const fromEnv = envFileValue('VOXDEV_TEAM_TOKEN')
  if (fromEnv) return fromEnv
  const local = localTeamFile().token
  return typeof local === 'string' ? local.trim() : ''
}

export function teamApiConfigured(): boolean {
  return Boolean(teamApiUrl())
}

export function teamProviderReady(provider: AiProvider): boolean {
  return Boolean(cached.ok && cached.providers[provider])
}

export function teamApiReady(): boolean {
  return cached.ok
}

export function teamAgents(): TeamStatus['agents'] {
  return cached.agents
}

export function teamVoiceReady(): boolean {
  return Boolean(cached.ok && cached.voice)
}

export async function teamVoiceRequest<T>(path: '/v1/voice/stt' | '/v1/voice/tts', body: unknown): Promise<T> {
  const url = teamApiUrl()
  if (!url) throw new Error('Team API is not ready')
  const token = teamApiToken()
  const res = await fetch(`${url}${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {})
    },
    body: JSON.stringify(body ?? {})
  })
  const data = (await res.json()) as T & { ok?: boolean; error?: string }
  if (!res.ok || data?.ok === false) {
    throw new Error(data?.error || `Team voice failed (${res.status})`)
  }
  return data
}

function asProvider(value: unknown): AiProvider | null {
  if (value === 'groq' || value === 'google' || value === 'openrouter' || value === 'nvidia') {
    return value
  }
  return null
}

export async function refreshTeamApi(force = false): Promise<TeamStatus> {
  const url = teamApiUrl()
  if (!url) {
    cached = { ok: false, url: '', providers: { ...EMPTY_PROVIDERS }, agents: [], voice: false }
    cachedAt = Date.now()
    return cached
  }
  if (!force && Date.now() - cachedAt < 15000 && cached.url === url) return cached
  try {
    const token = teamApiToken()
    const res = await fetch(`${url}/v1/agents`, {
      headers: token ? { authorization: `Bearer ${token}` } : {}
    })
    const data = (await res.json()) as {
      ok?: boolean
      agents?: Array<{ name?: string; provider?: string; model?: string; role?: string }>
      providers?: Partial<Record<AiProvider, boolean>>
      voice?: boolean
    }
    if (!res.ok || !data?.ok) {
      cached = { ok: false, url, providers: { ...EMPTY_PROVIDERS }, agents: [], voice: false }
      cachedAt = Date.now()
      return cached
    }
    const providers = { ...EMPTY_PROVIDERS }
    for (const provider of Object.keys(EMPTY_PROVIDERS) as AiProvider[]) {
      providers[provider] = Boolean(data.providers?.[provider])
    }
    const agents = (data.agents ?? [])
      .map((agent) => {
        const provider = asProvider(agent.provider)
        if (!provider || typeof agent.name !== 'string' || typeof agent.model !== 'string') return null
        return {
          name: agent.name,
          provider,
          model: agent.model,
          role: typeof agent.role === 'string' ? agent.role : 'chat'
        }
      })
      .filter((agent): agent is TeamStatus['agents'][number] => Boolean(agent))
    cached = { ok: true, url, providers, agents, voice: Boolean(data.voice) }
    cachedAt = Date.now()
    return cached
  } catch {
    cached = { ok: false, url, providers: { ...EMPTY_PROVIDERS }, agents: [], voice: false }
    cachedAt = Date.now()
    return cached
  }
}

function providerFromUrl(url: string): AiProvider | null {
  if (url.includes('api.groq.com')) return 'groq'
  if (url.includes('openrouter.ai')) return 'openrouter'
  if (url.includes('nvidia.com')) return 'nvidia'
  if (url.includes('googleapis.com')) return 'google'
  return null
}

function pathFromUrl(provider: AiProvider, url: string): string {
  const base =
    provider === 'groq'
      ? 'https://api.groq.com/openai/v1'
      : provider === 'openrouter'
        ? 'https://openrouter.ai/api/v1'
        : provider === 'nvidia'
          ? 'https://integrate.api.nvidia.com/v1'
          : 'https://generativelanguage.googleapis.com/v1beta'
  return url.startsWith(base) ? url.slice(base.length) || '/' : '/'
}

export async function providerFetch(input: {
  url: string
  apiKey: string
  method?: 'GET' | 'POST'
  headers?: Record<string, string>
  body?: string
  signal?: AbortSignal
}): Promise<Response> {
  if (input.apiKey !== TEAM_KEY) {
    return fetch(input.url, {
      method: input.method || (input.body ? 'POST' : 'GET'),
      headers: input.headers,
      body: input.body,
      signal: input.signal
    })
  }
  const url = teamApiUrl()
  const provider = providerFromUrl(input.url)
  if (!url || !provider) {
    throw new Error('Team API is not ready')
  }
  const token = teamApiToken()
  let body: unknown = undefined
  if (input.body) {
    try {
      body = JSON.parse(input.body) as unknown
    } catch {
      body = {}
    }
  }
  return fetch(`${url}/v1/proxy`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {})
    },
    body: JSON.stringify({
      provider,
      method: input.method || (input.body ? 'POST' : 'GET'),
      path: pathFromUrl(provider, input.url),
      body
    }),
    signal: input.signal
  })
}
