import { useCallback, useEffect, useRef, useState } from 'react'
import { getSettings } from '../lib/appearance'

export type QueuedMessage = { id: string; text: string; question: string }

type Options = {
  busy: boolean
  isBusy: () => boolean
  send: (message: QueuedMessage) => Promise<void>
  /** Stops the running turn. Resolves once the backend has let go. */
  stop: () => Promise<void>
}

/** Messages typed while the agent is still working. */
export function useChatQueue({ busy, isBusy, send, stop }: Options): {
  queue: QueuedMessage[]
  paused: boolean
  enqueue: (text: string, question: string) => void
  remove: (id: string) => void
  sendNow: (id: string) => void
  resume: () => void
  clear: () => void
  /** Call when the user stops a turn, so queued messages wait. */
  hold: () => void
  /** Marks the start of a turn. The returned check is false once a newer turn replaced it. */
  beginTurn: () => () => boolean
  endTurn: () => void
} {
  const [queue, setQueue] = useState<QueuedMessage[]>([])
  const [paused, setPaused] = useState(false)
  const queueRef = useRef<QueuedMessage[]>([])
  const pausedRef = useRef(false)
  const turnRef = useRef(0)
  const inflightRef = useRef<Promise<void> | null>(null)
  const settleRef = useRef<(() => void) | null>(null)
  const switchingRef = useRef(false)
  const latest = useRef({ isBusy, send, stop })
  latest.current = { isBusy, send, stop }

  const commit = useCallback((next: QueuedMessage[]): void => {
    queueRef.current = next
    setQueue(next)
    if (!next.length) {
      pausedRef.current = false
      setPaused(false)
    }
  }, [])

  const endTurn = useCallback((): void => {
    settleRef.current?.()
    settleRef.current = null
    inflightRef.current = null
  }, [])

  const beginTurn = useCallback((): (() => boolean) => {
    turnRef.current += 1
    const turn = turnRef.current
    pausedRef.current = false
    setPaused(false)
    inflightRef.current = new Promise((resolve) => {
      settleRef.current = resolve
    })
    return () => turn === turnRef.current
  }, [])

  const hold = useCallback((): void => {
    if (switchingRef.current || !queueRef.current.length) return
    pausedRef.current = true
    setPaused(true)
  }, [])

  const dispatch = useCallback(
    async (id: string): Promise<void> => {
      const message = queueRef.current.find((item) => item.id === id)
      if (!message || switchingRef.current) return
      commit(queueRef.current.filter((item) => item.id !== id))
      pausedRef.current = false
      setPaused(false)
      switchingRef.current = true
      try {
        if (latest.current.isBusy()) {
          turnRef.current += 1
          await latest.current.stop()
        }
        const pending = inflightRef.current
        if (pending) {
          turnRef.current += 1
          await Promise.race([pending, new Promise((resolve) => setTimeout(resolve, 5000))])
        }
      } finally {
        switchingRef.current = false
      }
      void latest.current.send(message)
    },
    [commit]
  )

  const enqueue = useCallback(
    (text: string, question: string): void => {
      const message = { id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, text, question }
      commit([...queueRef.current, message])
      if (getSettings().queueMode === 'stop-and-send') void dispatch(message.id)
    },
    [commit, dispatch]
  )

  useEffect(() => {
    if (busy || paused || !queue.length) return
    // Give the finished turn a moment to release audio and wake-word state.
    const timer = window.setTimeout(() => {
      const next = queueRef.current[0]
      if (next && !pausedRef.current && !latest.current.isBusy()) void dispatch(next.id)
    }, 250)
    return () => window.clearTimeout(timer)
  }, [busy, paused, queue, dispatch])

  return {
    queue,
    paused,
    enqueue,
    remove: (id) => commit(queueRef.current.filter((item) => item.id !== id)),
    sendNow: (id) => void dispatch(id),
    resume: () => {
      pausedRef.current = false
      setPaused(false)
    },
    clear: () => commit([]),
    hold,
    beginTurn,
    endTurn
  }
}
