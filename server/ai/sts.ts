import { ElevenLabsClient } from '@elevenlabs/elevenlabs-js'
import {
  ELEVENLABS_OUTPUT_FORMAT,
  ELEVENLABS_PROVIDER_LABEL,
  resolveElevenLabsVoiceId
} from './elevenlabsEnv'
import type { TtsResult } from './tts'

export const ELEVENLABS_STS_MODEL = 'eleven_multilingual_sts_v2'

/** Revoice recorded speech into the ElevenLabs voice. Agent text still uses TTS. */
export async function convertElevenLabsSpeech(input: {
  audioBase64: string
  format?: string
  apiKey: string
  voice?: string
}): Promise<TtsResult> {
  const apiKey = input.apiKey.trim()
  if (!apiKey) return { ok: false, error: 'ElevenLabs API key not set' }
  let bytes: Buffer
  try {
    bytes = Buffer.from(input.audioBase64, 'base64')
  } catch {
    return { ok: false, error: 'Invalid base64 audio' }
  }
  if (bytes.length < 64) return { ok: false, error: 'Audio clip too short for speech to speech' }

  const voice = resolveElevenLabsVoiceId(input.voice)
  const client = new ElevenLabsClient({ apiKey })
  const format = (input.format || 'webm').toLowerCase()
  const mime = format.includes('wav')
    ? 'audio/wav'
    : format.includes('mp3') || format.includes('mpeg')
      ? 'audio/mpeg'
      : 'audio/webm'

  let audioStream: ReadableStream<Uint8Array>
  try {
    audioStream = await client.speechToSpeech.convert(voice, {
      audio: new Blob([new Uint8Array(bytes)], { type: mime }),
      modelId: ELEVENLABS_STS_MODEL,
      outputFormat: ELEVENLABS_OUTPUT_FORMAT,
      optimizeStreamingLatency: 3
    })
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }

  const chunks: Buffer[] = []
  try {
    const reader = audioStream.getReader()
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (value) chunks.push(Buffer.from(value))
    }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }

  const buf = Buffer.concat(chunks)
  if (!buf.length) return { ok: false, error: 'ElevenLabs speech to speech returned empty audio' }
  return {
    ok: true,
    audioBase64: buf.toString('base64'),
    mimeType: 'audio/mpeg',
    sampleRate: 44100,
    model: ELEVENLABS_STS_MODEL,
    voice,
    providerLabel: ELEVENLABS_PROVIDER_LABEL,
    bytes: buf.length
  }
}
