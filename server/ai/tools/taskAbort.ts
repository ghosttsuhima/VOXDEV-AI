import type { ChildProcess } from 'child_process'

let aborted = false
let activeChild: ChildProcess | null = null
let activeFetch: AbortController | null = null

export function beginTask(): void {
  aborted = false
  activeFetch = new AbortController()
}

export function isTaskAborted(): boolean {
  return aborted
}

export function abortSignal(): AbortSignal | undefined {
  return activeFetch?.signal
}

export function throwIfAborted(): void {
  if (aborted) throw new Error('Stopped.')
}

export function trackChild(child: ChildProcess): void {
  activeChild = child
}

export function clearChild(child: ChildProcess): void {
  if (activeChild === child) activeChild = null
}

export function abortTask(): void {
  aborted = true
  try {
    activeFetch?.abort()
  } catch {
    /* already aborted */
  }
  const child = activeChild
  activeChild = null
  if (!child || child.killed) return
  try {
    child.kill()
  } catch {
    /* already gone */
  }
  if (process.platform === 'win32' && child.pid) {
    try {
      process.kill(child.pid)
    } catch {
      /* already gone */
    }
  }
}
