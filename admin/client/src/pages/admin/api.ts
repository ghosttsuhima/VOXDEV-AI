type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

export class AdminApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly details?: unknown
  ) {
    super(message)
  }
}

async function request<T>(method: Method, path: string, body?: unknown): Promise<T> {
  const api = window.electronAPI?.adminRequest
  if (!api) throw new AdminApiError(0, 'Admin bridge unavailable — restart VOXDEV AI.')
  const res = await api<T>({ method, path: `/api/admin${path}`, body })
  if (!res.ok) {
    const details = (res.data as { error?: { details?: unknown } } | null)?.error?.details
    const detailText = Array.isArray(details)
      ? details
          .map((d: { path?: string; message?: string }) => (d.path ? `${d.path}: ${d.message}` : d.message))
          .join(' · ')
      : ''
    throw new AdminApiError(res.status, [res.error || `Request failed (${res.status})`, detailText].filter(Boolean).join(' — '), details)
  }
  return res.data
}

export const adminApi = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body ?? {}),
  put: <T>(path: string, body: unknown) => request<T>('PUT', path, body),
  patch: <T>(path: string, body: unknown) => request<T>('PATCH', path, body),
  del: <T>(path: string) => request<T>('DELETE', path)
}

export function qs(params: Record<string, string | number | boolean | undefined | null>): string {
  const sp = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '') continue
    sp.set(k, String(v))
  }
  const s = sp.toString()
  return s ? `?${s}` : ''
}

export type PlanTier = 'FREE' | 'PRO' | 'TEAM'
export type Provider = 'GROQ' | 'GEMINI' | 'OPENROUTER' | 'OLLAMA_CLOUD'
export type FeatureType = 'CHAT' | 'AGENT_EDIT' | 'VOICE_STT' | 'VOICE_TTS' | 'WEB_SEARCH'
export type UsageStatus = 'SUCCESS' | 'RATE_LIMITED' | 'ERROR'

export type Paged<T> = { items: T[]; page: number; pageSize: number; total: number; totalPages: number }

export type AdminUser = {
  id: string
  email: string
  name: string
  planTier: PlanTier
  role: 'USER' | 'SUPER_ADMIN'
  status: 'ACTIVE' | 'SUSPENDED'
  customDailyChatBonus: number
  customDailyVoiceBonus: number
  quotaResetAt: string | null
  lastActiveAt: string | null
  createdAt: string
  chatUsedToday?: number
}

export type AiModel = {
  id: string
  slug: string
  displayName: string
  provider: Provider
  minPlan: 'FREE' | 'PRO'
  isEnabled: boolean
  isAutoModeCandidate: boolean
  priorityOrder: number
  fallbackSlug: string | null
  inputCostPer1M: number
  outputCostPer1M: number
}

export type PlanConfig = {
  tier: PlanTier
  dailyChatLimit: number
  dailyProModelLimit: number
  dailyVoiceSecondsLimit: number
  maxContextChars: number
  webSearchEnabled: boolean
  userCount?: number
}

export type LanguageEntry = { code: string; name: string; defaultVoiceId: string; enabled: boolean }

export type VoiceConfig = {
  sttProvider: 'DEEPGRAM_NOVA3' | 'GROQ_WHISPER' | 'LOCAL_WHISPER'
  ttsProvider: 'HEYGEN_TURBO' | 'ELEVENLABS_FLASH' | 'SARVAM_AI'
  maxRecordSeconds: number
  vadSilenceMs: number
  enabledLanguages: LanguageEntry[]
  sttCostPerMinuteUsd: number
  ttsCostPerMinuteUsd: number
  updatedAt: string
}

export type SystemSetting = {
  dailySpendCapUsd: number
  circuitBreakerTriggered: boolean
  minSupportedIdeVersion: string
  forceUpdate: boolean
  announcementBanner: string | null
  featureFlags: Record<string, boolean | number | string>
  spend24hUsd: number
  updatedAt: string
}

export type UsageLog = {
  id: string
  userId: string
  featureType: FeatureType
  modelSlug: string | null
  isProModel: boolean
  tokensIn: number
  tokensOut: number
  audioSeconds: number
  estimatedCostUsd: number
  latencyMs: number | null
  status: UsageStatus
  errorMessage: string | null
  createdAt: string
  user?: { id: string; email: string; name: string; planTier: PlanTier }
}
