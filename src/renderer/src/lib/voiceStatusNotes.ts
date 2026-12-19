const LIVE_VOICE_NOTES = new Set([
  'Listening...',
  'Transcribing…',
  'Transcribing...',
  'Heard "Hey Voxdev"…'
])

/** Drop in-progress voice status notes so an idle window does not still say Listening. */
export function withoutLiveVoiceNotes<T extends { role: string; text: string }>(messages: T[]): T[] {
  return messages.filter((message) => !(message.role === 'note' && LIVE_VOICE_NOTES.has(message.text)))
}
