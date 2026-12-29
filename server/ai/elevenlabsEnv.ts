import { existsSync, readFileSync } from 'fs'
import { join } from 'path'

export const ELEVENLABS_MODEL = 'eleven_flash_v2_5'
export const ELEVENLABS_PROVIDER_LABEL = 'ElevenLabs'
export const ELEVENLABS_OUTPUT_FORMAT = 'mp3_44100_128' as const

function envFileValue(name: string): string | null {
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
  return null
}

export function elevenLabsApiKey(): string | null {
  return envFileValue('ELEVENLABS_API_KEY')
}

export function elevenLabsVoiceId(): string {
  return envFileValue('ELEVENLABS_VOICE_ID') || 'Ms9OTvWb99V6DwRHZn6q'
}

/** Keep a real ElevenLabs voice id. Empty values fall back to .env. */
export function resolveElevenLabsVoiceId(raw?: string | null): string {
  const voice = (raw || '').trim()
  if (!voice) return elevenLabsVoiceId()
  return voice
}
