import { useCallback, useEffect, useRef, useState } from 'react'
import type { WakeWordDetectPayload, WakeWordEngine } from 'openwakeword-wasm-browser'
import { createVoxWakeEngine } from '../lib/voxWakeEngine'

export type WakeWordStatus = 'idle' | 'loading' | 'listening' | 'paused' | 'error'

export type UseWakeWordOptions = {
  enabled?: boolean
  onDetected?: (payload: WakeWordDetectPayload) => void
  onError?: (message: string) => void
}

const MODEL_FILES: Record<string, string> = {
  hey_voxdev: 'hey_voxdev_v0.1.onnx'
}

const WAKE_KEYWORDS = ['hey_voxdev']
const ASSET_BASE = import.meta.env.DEV ? '/' : './'
const DETECT_GAP_MS = 700

/**
 * Windows phrase wake hears "Voxdev" and "Hey Voxdev" immediately.
 * The local hey_voxdev model is the fallback when that listener is unavailable.
 * pause() frees the mic for the spoken command. Only the focused window starts the fallback mic.
 */
export function useWakeWord({ enabled = true, onDetected, onError }: UseWakeWordOptions = {}): {
  status: WakeWordStatus
  pause: () => Promise<void>
  resume: () => Promise<void>
} {
  const [status, setStatus] = useState<WakeWordStatus>('idle')
  const engineRef = useRef<WakeWordEngine | null>(null)
  const windowsRef = useRef(false)
  const loadedRef = useRef(false)
  const startedRef = useRef(false)
  const pausedRef = useRef(false)
  const lastDetectAt = useRef(0)
  const cbRef = useRef({ onDetected, onError })
  useEffect(() => {
    cbRef.current = { onDetected, onError }
  })

  const emitDetect = (payload: WakeWordDetectPayload): void => {
    const now = Date.now()
    if (pausedRef.current) return
    if (now - lastDetectAt.current < DETECT_GAP_MS) return
    lastDetectAt.current = now
    cbRef.current.onDetected?.(payload)
  }

  const pause = useCallback(async () => {
    const alreadyPaused = pausedRef.current
    pausedRef.current = true
    if (windowsRef.current && !alreadyPaused) {
      await window.electronAPI?.wakePause?.()
    }
    const engine = engineRef.current
    if (engine && startedRef.current) {
      startedRef.current = false
      try {
        await engine.stop()
      } catch {
        /* already stopped */
      }
    }
    setStatus((current) => (current === 'error' ? current : 'paused'))
  }, [])

  const resume = useCallback(async () => {
    const wasPaused = pausedRef.current
    pausedRef.current = false
    if (windowsRef.current) {
      if (wasPaused) await window.electronAPI?.wakeResume?.()
      setStatus('listening')
      return
    }
    const engine = engineRef.current
    if (!engine || startedRef.current) return
    if (!loadedRef.current) {
      setStatus('loading')
      return
    }
    if (!document.hasFocus()) {
      setStatus('paused')
      pausedRef.current = true
      return
    }
    try {
      await engine.start({
        gain: 1.5
      })
      startedRef.current = true
      setStatus('listening')
    } catch (error) {
      setStatus('error')
      cbRef.current.onError?.(error instanceof Error ? error.message : String(error))
    }
  }, [])

  useEffect(() => {
    if (!enabled) return undefined

    let cancelled = false
    let offHeard: (() => void) | undefined
    const engine: WakeWordEngine = createVoxWakeEngine({
      keywords: WAKE_KEYWORDS,
      modelFiles: MODEL_FILES,
      baseAssetUrl: `${ASSET_BASE}openwakeword/models`,
      ortWasmPath: `${ASSET_BASE}openwakeword/ort/`,
      detectionThreshold: 0.32,
      vadHangoverFrames: 8,
      cooldownMs: 800
    })
    engineRef.current = engine

    const startOnnx = async (): Promise<void> => {
      const offDetect = engine.on('detect', (payload) => {
        emitDetect(payload)
      })
      const offError = engine.on('error', (error) => {
        setStatus('error')
        cbRef.current.onError?.(error instanceof Error ? error.message : String(error))
      })
      const previousOff = offHeard
      offHeard = () => {
        previousOff?.()
        offDetect()
        offError()
      }
      setStatus('loading')
      await engine.load()
      if (cancelled) return
      loadedRef.current = true
      if (pausedRef.current || !document.hasFocus()) {
        pausedRef.current = true
        setStatus('paused')
        return
      }
      await engine.start({ gain: 1.5 })
      if (cancelled) return
      startedRef.current = true
      setStatus('listening')
    }

    const onFocus = (): void => {
      if (cancelled || pausedRef.current) return
      if (windowsRef.current) return
      if (!loadedRef.current || startedRef.current) return
      void engine
        .start({ gain: 1.5 })
        .then(() => {
          if (cancelled || pausedRef.current) {
            startedRef.current = false
            void engine.stop().catch(() => undefined)
            return
          }
          startedRef.current = true
          setStatus('listening')
        })
        .catch(() => undefined)
    }

    const onBlur = (): void => {
      if (windowsRef.current) return
      if (!startedRef.current) return
      startedRef.current = false
      void engine.stop().catch(() => undefined)
      setStatus((current) => (current === 'error' ? current : 'paused'))
    }

    window.addEventListener('focus', onFocus)
    window.addEventListener('blur', onBlur)

    const bootTimer = setTimeout(() => {
      void (async () => {
        try {
          let windows = await window.electronAPI?.wakeStatus?.()
          if (!windows?.ok) {
            await new Promise((resolve) => setTimeout(resolve, 400))
            windows = await window.electronAPI?.wakeStatus?.()
          }
          if (cancelled) return
          if (windows?.ok) {
            windowsRef.current = true
            const offWindows = window.electronAPI?.onWakeHeard?.((payload) => {
              emitDetect({
                keyword: payload.phrase,
                score: 1,
                at: performance.now()
              })
            })
            const previousOff = offHeard
            offHeard = () => {
              previousOff?.()
              offWindows?.()
            }
            if (!pausedRef.current) setStatus('listening')
            return
          }
          if (!navigator.mediaDevices?.getUserMedia) {
            throw new Error('Microphone API unavailable in this window')
          }
          await startOnnx()
        } catch (error) {
          if (!cancelled && !windowsRef.current) {
            setStatus('error')
            cbRef.current.onError?.(error instanceof Error ? error.message : String(error))
          }
        }
      })()
    }, 0)

    return () => {
      cancelled = true
      clearTimeout(bootTimer)
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('blur', onBlur)
      offHeard?.()
      loadedRef.current = false
      startedRef.current = false
      pausedRef.current = false
      engineRef.current = null
      void engine.stop().catch(() => undefined)
      setStatus('idle')
    }
  }, [enabled])

  return { status, pause, resume }
}
