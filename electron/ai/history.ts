import type { Msg } from './askAI'

/** Per-BrowserWindow chat history for AI turns. */
const byWindow = new Map<number, Msg[]>()

const MAX_TURNS = 10

export function getHistory(windowId: number): Msg[] {
  return byWindow.get(windowId) ?? []
}

export function appendTurn(windowId: number, user: Msg, assistant: Msg): Msg[] {
  const current = getHistory(windowId)
  const next = [...current, user, assistant]
  // Keep last N user+assistant pairs (2 msgs each).
  const trimmed = next.slice(-(MAX_TURNS * 2))
  byWindow.set(windowId, trimmed)
  return trimmed
}

export function clearHistory(windowId: number): void {
  byWindow.delete(windowId)
}

export function clearAllHistory(): void {
  byWindow.clear()
}
