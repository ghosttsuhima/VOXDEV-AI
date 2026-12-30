export type PendingAskPayload = {
  question: string
  file?: { name: string; path?: string; content: string; version?: number } | null
  model?: string
  provider?: 'groq' | 'google' | 'openrouter' | 'nvidia'
  workspaceRoot?: string
}

export type PendingTask = {
  id: string
  path: string
  payload: PendingAskPayload
}

const byWindow = new Map<number, PendingTask>()

export function savePendingTask(windowId: number, task: PendingTask): void {
  byWindow.set(windowId, task)
}

export function getPendingTask(windowId: number): PendingTask | null {
  return byWindow.get(windowId) ?? null
}

export function takePendingTask(windowId: number, id?: string): PendingTask | null {
  const current = byWindow.get(windowId)
  if (!current) return null
  if (id && current.id !== id) return null
  byWindow.delete(windowId)
  return current
}

export function clearPendingTask(windowId: number): void {
  byWindow.delete(windowId)
}
