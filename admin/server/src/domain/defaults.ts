import type { AiProvider, ModelAccessTier, PlanTier, SttProvider, TtsProvider } from '@prisma/client'

export type LanguageEntry = {
  code: string
  name: string
  defaultVoiceId: string
  enabled: boolean
}

export type ModelSeed = {
  slug: string
  displayName: string
  provider: AiProvider
  minPlan: ModelAccessTier
  isEnabled: boolean
  isAutoModeCandidate: boolean
  priorityOrder: number
  fallbackSlug: string | null
  inputCostPer1M: number
  outputCostPer1M: number
}

/** Matches the IDE defaults in electron/ai/askAI.ts, listModels.ts and openrouter/ask.ts. */
export const DEFAULT_MODELS: ModelSeed[] = [
  {
    slug: 'openai/gpt-oss-120b',
    displayName: 'GPT OSS 120B (Groq)',
    provider: 'GROQ',
    minPlan: 'FREE',
    isEnabled: true,
    isAutoModeCandidate: true,
    priorityOrder: 10,
    fallbackSlug: 'openai/gpt-oss-20b',
    inputCostPer1M: 0.15,
    outputCostPer1M: 0.6
  },
  {
    slug: 'openai/gpt-oss-20b',
    displayName: 'GPT OSS 20B (Groq)',
    provider: 'GROQ',
    minPlan: 'FREE',
    isEnabled: true,
    isAutoModeCandidate: false,
    priorityOrder: 20,
    fallbackSlug: null,
    inputCostPer1M: 0.075,
    outputCostPer1M: 0.3
  },
  {
    slug: 'llama-3.3-70b-versatile',
    displayName: 'Llama 3.3 70B (Groq)',
    provider: 'GROQ',
    minPlan: 'FREE',
    isEnabled: true,
    isAutoModeCandidate: false,
    priorityOrder: 30,
    fallbackSlug: 'openai/gpt-oss-20b',
    inputCostPer1M: 0.59,
    outputCostPer1M: 0.79
  },
  {
    slug: 'gemini-3.5-flash-lite',
    displayName: 'Gemini 3.5 Flash-Lite',
    provider: 'GEMINI',
    minPlan: 'FREE',
    isEnabled: true,
    isAutoModeCandidate: true,
    priorityOrder: 40,
    fallbackSlug: 'gemini-3.1-flash-lite',
    inputCostPer1M: 0.1,
    outputCostPer1M: 0.4
  },
  {
    slug: 'gemini-3.1-flash-lite',
    displayName: 'Gemini 3.1 Flash-Lite',
    provider: 'GEMINI',
    minPlan: 'FREE',
    isEnabled: true,
    isAutoModeCandidate: false,
    priorityOrder: 50,
    fallbackSlug: null,
    inputCostPer1M: 0.1,
    outputCostPer1M: 0.4
  },
  {
    slug: 'gemini-2.5-pro',
    displayName: 'Gemini 2.5 Pro',
    provider: 'GEMINI',
    minPlan: 'PRO',
    isEnabled: true,
    isAutoModeCandidate: false,
    priorityOrder: 60,
    fallbackSlug: 'gemini-3.5-flash-lite',
    inputCostPer1M: 1.25,
    outputCostPer1M: 10
  },
  {
    slug: 'meta/muse-ember-1.1:free',
    displayName: 'Muse Ember 1.1 (OpenRouter, free)',
    provider: 'OPENROUTER',
    minPlan: 'FREE',
    isEnabled: true,
    isAutoModeCandidate: true,
    priorityOrder: 70,
    fallbackSlug: null,
    inputCostPer1M: 0,
    outputCostPer1M: 0
  },
  {
    slug: 'kimi-k3.1-pro:cloud',
    displayName: 'Kimi K3.1 Pro (Ollama Cloud)',
    provider: 'OLLAMA_CLOUD',
    minPlan: 'PRO',
    isEnabled: true,
    isAutoModeCandidate: false,
    priorityOrder: 80,
    fallbackSlug: 'openai/gpt-oss-120b',
    inputCostPer1M: 0.6,
    outputCostPer1M: 2.5
  }
]

export type PlanSeed = {
  tier: PlanTier
  dailyChatLimit: number
  dailyProModelLimit: number
  dailyVoiceSecondsLimit: number
  maxContextChars: number
  webSearchEnabled: boolean
}

export const DEFAULT_PLANS: PlanSeed[] = [
  {
    tier: 'FREE',
    dailyChatLimit: 50,
    dailyProModelLimit: 0,
    dailyVoiceSecondsLimit: 300,
    maxContextChars: 24_000,
    webSearchEnabled: false
  },
  {
    tier: 'PRO',
    dailyChatLimit: 1_000,
    dailyProModelLimit: 150,
    dailyVoiceSecondsLimit: 3_600,
    maxContextChars: 200_000,
    webSearchEnabled: true
  },
  {
    tier: 'TEAM',
    dailyChatLimit: 3_000,
    dailyProModelLimit: 500,
    dailyVoiceSecondsLimit: 14_400,
    maxContextChars: 400_000,
    webSearchEnabled: true
  }
]

/** Voice ids are HeyGen Voice Turbo ids supported by electron/ai/tts.ts. */
export const DEFAULT_LANGUAGES: LanguageEntry[] = [
  { code: 'en', name: 'English', defaultVoiceId: 'nadine', enabled: true },
  { code: 'hi', name: 'Hindi', defaultVoiceId: 'sabrina', enabled: true },
  { code: 'gu', name: 'Gujarati', defaultVoiceId: 'noelle', enabled: true },
  { code: 'ta', name: 'Tamil', defaultVoiceId: 'meredith', enabled: true },
  { code: 'te', name: 'Telugu', defaultVoiceId: 'tabitha', enabled: true },
  { code: 'bgc', name: 'Haryanvi', defaultVoiceId: 'bram', enabled: true },
  { code: 'fr', name: 'French', defaultVoiceId: 'lucian', enabled: true },
  { code: 'es', name: 'Spanish', defaultVoiceId: 'vincent', enabled: true },
  { code: 'ru', name: 'Russian', defaultVoiceId: 'gareth', enabled: true }
]

export const DEFAULT_VOICE_CONFIG: {
  sttProvider: SttProvider
  ttsProvider: TtsProvider
  maxRecordSeconds: number
  vadSilenceMs: number
  enabledLanguages: LanguageEntry[]
  sttCostPerMinuteUsd: number
  ttsCostPerMinuteUsd: number
} = {
  sttProvider: 'GROQ_WHISPER',
  ttsProvider: 'HEYGEN_TURBO',
  maxRecordSeconds: 30,
  vadSilenceMs: 1200,
  enabledLanguages: DEFAULT_LANGUAGES,
  sttCostPerMinuteUsd: 0.000667,
  ttsCostPerMinuteUsd: 0.03
}

export type FeatureFlags = Record<string, boolean | number | string>

export const DEFAULT_FEATURE_FLAGS: FeatureFlags = {
  voiceAssistant: true,
  agentEdits: true,
  webSearch: false,
  ideRunActiveFile: true,
  /** When false, models not registered in AiModel are rejected by preflight. */
  allowUnregisteredModels: true
}

export const DEFAULT_SYSTEM_SETTING = {
  dailySpendCapUsd: 25,
  circuitBreakerTriggered: false,
  minSupportedIdeVersion: '1.0.0',
  forceUpdate: false,
  announcementBanner: null as string | null,
  featureFlags: DEFAULT_FEATURE_FLAGS
}

export const SINGLETON_ID = 'default'
