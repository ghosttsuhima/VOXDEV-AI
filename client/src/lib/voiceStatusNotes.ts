const LIVE_VOICE_NOTES = new Set([
  'Listening...',
  'Transcribing…',
  'Transcribing...',
  'Heard "Hello Voxdev"…',
  'Heard "Hey Voxdev"…',
  'Heard "My Voxdev"…',
  'Heard "Voxdev"…'
])

/** Drop in-progress voice status notes so an idle window does not still say Listening. */
export function withoutLiveVoiceNotes<T extends { role: string; text: string }>(messages: T[]): T[] {
  return messages.filter((message) => {
    if (message.role !== 'note') return true
    if (LIVE_VOICE_NOTES.has(message.text)) return false
    return !(message.text.startsWith('Heard "') && message.text.endsWith('…'))
  })
}

/** Keep one copy of a repeated voice note, such as the wake prompt. */
export function appendVoiceNote<T extends { role: string; text: string }>(
  messages: T[],
  text: string
): T[] {
  const last = messages[messages.length - 1]
  if (last && last.role === 'note' && last.text === text) return messages
  return [...messages, { role: 'note', text } as T]
}

export function heardWakeNote(_phrase?: string): string {
  return 'Heard "Voxdev"…'
}

function normalizeVoiceText(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

const WAKE_ONLY =
  /^(?:hey )?(?:vox ?dev|voxdev)$/

/** True when STT only heard the wake word, including common mishears such as "Hey, Vox Staff." */
export function isWakeOnlyTranscript(text: string): boolean {
  return WAKE_ONLY.test(normalizeVoiceText(text))
}

/** Drop a leading wake phrase so "Voxdev, list files" stays a command. */
export function stripLeadingWakePhrase(text: string): string {
  return text
    .replace(
      /^\s*(?:hey[,.]?\s+)?(?:vox\s*dev|voxdev)[,.:;!\-\s]*/i,
      ''
    )
    .trim()
}

function isPromptLeakTranscript(text: string): boolean {
  const lower = text.toLowerCase()
  return (
    lower.includes('never use urdu') ||
    lower.includes('devanagari script') ||
    lower.includes('transcribe the speech in this audio') ||
    lower.includes('return only the transcript')
  )
}

function isHallucinatedTranscript(text: string): boolean {
  const lower = text.toLowerCase().replace(/\s+/g, ' ').trim()
  if (isPromptLeakTranscript(lower)) return true
  if (/thank you for watching|thank you all|please subscribe|subtitles by/.test(lower)) return true
  if (/vox, folder, file|folder, desktop, file/.test(lower)) return true
  if (/don't worry, i'm listening|take your time|suna nahi/.test(lower)) return true
  const parts = lower
    .split(/[.!?]+/)
    .map((part) => part.trim())
    .filter(Boolean)
  if (parts.length >= 3) {
    const unique = new Set(parts)
    if (unique.size <= Math.ceil(parts.length / 2)) return true
  }
  return false
}

/** Command text from a voice turn. Wake-only transcripts become empty and must not be sent. */
export function commandFromVoiceTranscript(text: string): string {
  if (isWakeOnlyTranscript(text) || isHallucinatedTranscript(text)) return ''
  const stripped = stripLeadingWakePhrase(text)
  if (!stripped || isWakeOnlyTranscript(stripped) || isHallucinatedTranscript(stripped)) return ''
  return stripped
}
