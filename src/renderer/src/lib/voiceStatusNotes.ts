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
