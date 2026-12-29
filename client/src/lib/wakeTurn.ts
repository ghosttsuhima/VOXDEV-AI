export type WakeTurnSnapshot = {
  listening: boolean
  wakeBusy: boolean
  chatBusy: boolean
  speaking: boolean
  replyPending: boolean
  idle: boolean
}

/** Shared wake-word turn used by Home chat and the IDE Agents panel. */
export async function runWakeVoiceTurn(input: {
  phrase?: string
  snapshot: () => WakeTurnSnapshot
  clearStuck: () => void
  setWakeBusy: (value: boolean) => void
  resetRetries: () => void
  pauseWake: () => Promise<void>
  addHeardNote: (phrase?: string) => void
  startCommandListen: () => Promise<void>
  resumeIfFree: () => Promise<void>
}): Promise<void> {
  const start = input.snapshot()
  if (start.listening || start.replyPending) return
  if (start.wakeBusy) {
    const stuck =
      !start.listening &&
      !start.chatBusy &&
      !start.speaking &&
      !start.replyPending &&
      start.idle
    if (!stuck) return
    input.clearStuck()
  }
  const ready = input.snapshot()
  if (ready.speaking || ready.chatBusy || ready.replyPending || ready.listening) return
  input.setWakeBusy(true)
  input.resetRetries()
  try {
    input.addHeardNote(input.phrase)
    await input.pauseWake()
    await input.startCommandListen()
    const end = input.snapshot()
    if (!end.speaking && !end.listening) {
      await input.resumeIfFree()
    }
  } finally {
    input.setWakeBusy(false)
  }
}
