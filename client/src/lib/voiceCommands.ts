/** After wake, wait this long for a command before the retry prompt. */
export const FIRST_SILENCE_MS = 4500

/** After the retry prompt, wait this long, then stop listening. */
export const SECOND_SILENCE_MS = 3500

/** After speech starts, stop and transcribe once this much trailing silence passes. */
export const COMMAND_SILENCE_MS = 900

/** Ignore the wake-word tail so it is not treated as the spoken command. */
export const WAKE_TAIL_IGNORE_MS = 80

export const NO_SPEECH_PROMPT =
  "Maaf kijiye, suna nahi maine. Don't worry, I'm listening. Take your time."

function normalizeVoiceCommand(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Hardcoded STOP command. A running listen, reply, or task must halt at once. */
export function isStopCommand(text: string): boolean {
  const normalized = normalizeVoiceCommand(text)
  return (
    normalized === 'stop' ||
    normalized === 'stop it' ||
    normalized === 'stop now' ||
    normalized === 'stop please' ||
    normalized === 'please stop' ||
    normalized === 'stop voxdev' ||
    normalized === 'stop vox dev' ||
    normalized === 'voxdev stop' ||
    normalized === 'vox dev stop'
  )
}
