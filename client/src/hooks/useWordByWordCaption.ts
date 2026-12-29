import { useCallback, useEffect, useRef, useState } from 'react'

const wordsOf = (text: string): string[] => {
  const clean = text.replace(/\s+/g, ' ').trim()
  return clean ? clean.split(' ') : []
}

/** Reveals a growing transcript one word at a time, like a caption. */
export function useWordByWordCaption(): {
  shown: string
  push: (text: string) => void
  reset: () => void
  whenShown: () => Promise<void>
} {
  const [shown, setShown] = useState('')
  const targetRef = useRef('')
  const shownCountRef = useRef(0)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const waitersRef = useRef<Array<() => void>>([])

  const settle = (): void => {
    const waiters = waitersRef.current
    waitersRef.current = []
    for (const waiter of waiters) waiter()
  }

  const pump = useCallback((): void => {
    if (timerRef.current) return
    const step = (): void => {
      const words = wordsOf(targetRef.current)
      if (shownCountRef.current >= words.length) {
        timerRef.current = null
        setShown(words.join(' '))
        settle()
        return
      }
      shownCountRef.current += 1
      setShown(words.slice(0, shownCountRef.current).join(' '))
      const backlog = words.length - shownCountRef.current
      timerRef.current = setTimeout(step, backlog > 8 ? 45 : 120)
    }
    step()
  }, [])

  const push = useCallback(
    (text: string): void => {
      if (!text || text === 'Transcribing…') return
      const nextWords = wordsOf(text)
      const prevWords = wordsOf(targetRef.current)
      let same = 0
      while (
        same < shownCountRef.current &&
        same < nextWords.length &&
        nextWords[same] === prevWords[same]
      ) {
        same += 1
      }
      if (same < shownCountRef.current) shownCountRef.current = same
      targetRef.current = nextWords.join(' ')
      pump()
    },
    [pump]
  )

  const reset = useCallback((): void => {
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = null
    targetRef.current = ''
    shownCountRef.current = 0
    setShown('')
    settle()
  }, [])

  const whenShown = useCallback(
    (): Promise<void> =>
      new Promise((resolve) => {
        if (shownCountRef.current >= wordsOf(targetRef.current).length && !timerRef.current) {
          resolve()
          return
        }
        waitersRef.current.push(resolve)
      }),
    []
  )

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    },
    []
  )

  return { shown, push, reset, whenShown }
}
