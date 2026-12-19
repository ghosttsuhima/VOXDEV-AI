const LIVE_VOICE_NOTES = new Set([
  'Listening...',
  'Transcribing…',
  'Transcribing...',
  'Heard "Hey Voxdev"…',
  'Heard "Voxdev"…',
  'Heard "Hey Vox"…'
])

/** Drop in-progress voice status notes so an idle window does not still say Listening. */
export function withoutLiveVoiceNotes<T extends { role: string; text: string }>(messages: T[]): T[] {
  return messages.filter((message) => {
    if (message.role !== 'note') return true
    if (LIVE_VOICE_NOTES.has(message.text)) return false
    return !(message.text.startsWith('Heard "') && message.text.endsWith('…'))
  })
}

export function heardWakeNote(phrase?: string): string {
  const raw = (phrase || 'voxdev').trim().toLowerCase()
  if (raw.includes('hey') && raw.includes('vox') && !raw.includes('voxdev')) return 'Heard "Hey Vox"…'
  if (raw.includes('hey')) return 'Heard "Hey Voxdev"…'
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
  /^(?:hey )?(?:vox ?dev|voxdev|vox staff|vox dave|box dev|fox dev|vox)$/

/** True when STT only heard the wake word, including common mishears such as "Hey, Vox Staff." */
export function isWakeOnlyTranscript(text: string): boolean {
  return WAKE_ONLY.test(normalizeVoiceText(text))
}

/** Drop a leading wake phrase so "Voxdev, list files" stays a command. */
export function stripLeadingWakePhrase(text: string): string {
  return text
    .replace(
      /^\s*(?:hey[,.]?\s+)?(?:vox\s*dev|voxdev|vox\s*staff|vox\s*dave|box\s*dev|fox\s*dev)(?:\s+dev)?[,.:;!\-\s]*/i,
      ''
    )
    .trim()
}

/** Command text from a voice turn. Wake-only transcripts become empty and must not be sent. */
export function commandFromVoiceTranscript(text: string): string {
  if (isWakeOnlyTranscript(text)) return ''
  const stripped = stripLeadingWakePhrase(text)
  if (!stripped || isWakeOnlyTranscript(stripped)) return ''
  return stripped
}
