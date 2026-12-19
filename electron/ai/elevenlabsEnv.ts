import { existsSync, readFileSync } from 'fs'
import { join } from 'path'

const LEGACY_VOICES = new Set([
  'nadine',
  'tabitha',
  'bram',
  'gareth',
  'noelle',
  'meredith',
  'sabrina',
  'lucian',
  'weston',
  'vincent'
])

/** Live-verified 19 Dec 2026 against the stored ElevenLabs key. */
export const ELEVENLABS_VOICE_PROVIDER = 'elevenlabs' as const
export const ELEVENLABS_MODEL = 'eleven_flash_v2_5'
export const ELEVENLABS_MODEL_FALLBACKS = [
  'eleven_flash_v2_5',
  'eleven_turbo_v2_5',
  'eleven_multilingual_v2',
  'eleven_flash_v2'
] as const
export const ELEVENLABS_PROVIDER_LABEL = 'ElevenLabs'
export const ELEVENLABS_OUTPUT_FORMAT = 'mp3_44100_128' as const
export const ELEVENLABS_DEFAULT_VOICE_ID = 'Ms9OTvWb99V6DwRHZn6q'

const extraEnvDirs: string[] = []

/** Search these folders for `.env` after cwd. Used for known project roots. */
export function setElevenLabsEnvSearchRoots(roots: string[]): void {
  extraEnvDirs.length = 0
  for (const root of roots) {
    const dir = root.trim()
    if (dir && !extraEnvDirs.includes(dir)) extraEnvDirs.push(dir)
  }
}

export function isElevenLabsApiKey(raw: string): boolean {
  const key = raw.trim()
  return key.startsWith('sk_') && !key.startsWith('sk-or-')
}

function envCandidates(): string[] {
  const files = [join(process.cwd(), '.env'), join(__dirname, '../../.env')]
  for (const dir of extraEnvDirs) files.push(join(dir, '.env'))
  return [...new Set(files)]
}

function envFileValue(name: string): string | null {
  const direct = process.env[name]?.trim()
  if (direct) return direct
  for (const file of envCandidates()) {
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
  return null
}

export function elevenLabsApiKey(): string | null {
  return envFileValue('ELEVENLABS_API_KEY')
}

export function elevenLabsVoiceId(): string {
  return envFileValue('ELEVENLABS_VOICE_ID') || ELEVENLABS_DEFAULT_VOICE_ID
}

export function isElevenLabsModelId(raw?: string | null): boolean {
  const model = (raw || '').trim()
  return /^eleven_[a-z0-9_]+$/i.test(model)
}

export function resolveElevenLabsModel(raw?: string | null): string {
  const model = (raw || '').trim()
  if (isElevenLabsModelId(model) && !model.startsWith('heygen/')) return model
  return ELEVENLABS_MODEL
}

export function elevenLabsModelChain(preferred?: string | null): string[] {
  const first = resolveElevenLabsModel(preferred)
  const chain = [first, ...ELEVENLABS_MODEL_FALLBACKS]
  return [...new Set(chain)]
}

export function isLegacyVoiceName(raw?: string | null): boolean {
  const voice = (raw || '').trim().toLowerCase()
  return !voice || LEGACY_VOICES.has(voice)
}

/** HeyGen names and case-folded ids are not valid ElevenLabs voice ids. */
export function resolveElevenLabsVoiceId(raw?: string | null): string {
  const fallback = elevenLabsVoiceId()
  const voice = (raw || '').trim()
  if (!voice || LEGACY_VOICES.has(voice.toLowerCase())) return fallback
  if (voice.toLowerCase() === fallback.toLowerCase()) return fallback
  return voice
}
