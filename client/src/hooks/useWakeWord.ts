import { useCallback, useEffect, useRef, useState } from 'react'
import type { WakeWordDetectPayload, WakeWordEngine } from 'openwakeword-wasm-browser'
import { confirmVoxdevClip, createVoxWakeEngine } from '../lib/voxWakeEngine'
import { isWakeKeyword } from '../lib/wakePhrase'

export type WakeWordStatus = 'idle' | 'loading' | 'listening' | 'paused' | 'error'

export type UseWakeWordOptions = {
  enabled?: boolean
  onDetected?: (payload: WakeWordDetectPayload) => void
  onStop?: () => void
  onError?: (message: string) => void
}

const MODEL_FILES: Record<string, string> = {
  voxdev: 'voxdev_v0.1.onnx'
}

const WAKE_KEYWORDS = ['voxdev']
const ASSET_BASE = import.meta.env.DEV ? '/' : './'
const DETECT_GAP_MS = 700

/**
 * Wake accepts only English "voxdev". "hey voxdev" is rejected.
 * Windows may propose a clip, then the local voxdev model confirms it before the command mic opens.
 * pause() frees the mic for the spoken command. Only the focused window starts the fallback mic.
 */
export function useWakeWord({ enabled = true, onDetected, onStop, onError }: UseWakeWordOptions = {}): {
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
  const confirmingRef = useRef(false)
  const lastDetectAt = useRef(0)
  const cbRef = useRef({ onDetected, onStop, onError })
  useEffect(() => {
    cbRef.current = { onDetected, onStop, onError }
  })

  const emitDetect = (payload: WakeWordDetectPayload): void => {
    if (!isWakeKeyword(payload.keyword)) return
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
    let engine: WakeWordEngine | null = null
    let engineLoad: Promise<WakeWordEngine> | null = null
    let pendingCandidate: { phrase: string; wavBase64: string } | null = null

    const loadEngine = async (): Promise<WakeWordEngine> => {
      if (engine && loadedRef.current) return engine
      if (engineLoad) return engineLoad
      engineLoad = (async () => {
        engine = createVoxWakeEngine({
          keywords: WAKE_KEYWORDS,
          modelFiles: MODEL_FILES,
          baseAssetUrl: `${ASSET_BASE}openwakeword/models`,
          ortWasmPath: `${ASSET_BASE}openwakeword/ort/`,
          detectionThreshold: 0.86,
          vadHangoverFrames: 6,
          cooldownMs: 1200
        })
        engineRef.current = engine
        const offDetect = engine.on('detect', (payload) => {
          if (windowsRef.current) return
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
        if (cancelled) return engine
        loadedRef.current = true
        return engine
      })()
      try {
        return await engineLoad
      } catch (error) {
        engineLoad = null
        throw error
      }
    }

    const confirmCandidate = async (payload: {
      phrase: string
      wavBase64: string
    }): Promise<void> => {
      if (cancelled || pausedRef.current) return
      if (!document.hasFocus()) return
      if (!isWakeKeyword(payload.phrase)) return
      if (confirmingRef.current) {
        pendingCandidate = payload
        return
      }
      try {
        await loadEngine()
      } catch (error) {
        cbRef.current.onError?.(error instanceof Error ? error.message : String(error))
        return
      }
      const current = engineRef.current
      if (!current || !loadedRef.current) {
        pendingCandidate = payload
        return
      }
      confirmingRef.current = true
      try {
        const result = await confirmVoxdevClip(current, payload.wavBase64)
        window.electronAPI?.reportWakeConfirm?.({
          phrase: payload.phrase,
          ok: result.ok,
          score: result.score,
          ms: result.ms
        })
        if (!result.ok || cancelled || pausedRef.current) return
        pendingCandidate = null
        emitDetect({
          keyword: 'voxdev',
          score: result.score,
          at: performance.now()
        })
      } catch (error) {
        window.electronAPI?.reportWakeConfirm?.({
          phrase: payload.phrase,
          ok: false,
          score: 0,
          error: error instanceof Error ? error.message : String(error)
        })
      } finally {
        confirmingRef.current = false
        if (pendingCandidate && !cancelled && !pausedRef.current) {
          const queued = pendingCandidate
          pendingCandidate = null
          void confirmCandidate(queued)
        }
      }
    }

    const startOnnxMic = async (): Promise<void> => {
      if (!engine || cancelled) return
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
      if (!engine || !loadedRef.current || startedRef.current) return
      void engine
        .start({ gain: 1.5 })
        .then(() => {
          if (cancelled || pausedRef.current) {
            startedRef.current = false
            void engine?.stop().catch(() => undefined)
            return
          }
          startedRef.current = true
          setStatus('listening')
        })
        .catch(() => undefined)
    }

    const onBlur = (): void => {
      if (windowsRef.current) return
      if (!startedRef.current || !engine) return
      startedRef.current = false
      void engine.stop().catch(() => undefined)
      setStatus((current) => (current === 'error' ? current : 'paused'))
    }

    window.addEventListener('focus', onFocus)
    window.addEventListener('blur', onBlur)

    const waitForWindowsWake = async (): Promise<boolean> => {
      if (!window.electronAPI?.wakeStatus) return false
      const deadline = Date.now() + 20000
      while (!cancelled && Date.now() < deadline) {
        const windows = await window.electronAPI.wakeStatus()
        if (windows?.ok) return true
        await new Promise((resolve) => setTimeout(resolve, 50))
      }
      const last = await window.electronAPI.wakeStatus()
      return Boolean(last?.ok)
    }

    const bootTimer = setTimeout(() => {
      void (async () => {
        try {
          const windowsReady = await waitForWindowsWake()
          if (cancelled) return
          if (windowsReady) {
            windowsRef.current = true
            const offCandidate = window.electronAPI?.onWakeCandidate?.((payload) => {
              void confirmCandidate(payload)
            })
            const offStop = window.electronAPI?.onStopHeard?.(() => {
              cbRef.current.onStop?.()
            })
            const previousOff = offHeard
            offHeard = () => {
              previousOff?.()
              offCandidate?.()
              offStop?.()
            }
            if (!pausedRef.current) setStatus('listening')
            return
          }
          if (window.electronAPI?.wakeStatus) {
            throw new Error('Windows wake listener start nahi hua.')
          }
          if (!navigator.mediaDevices?.getUserMedia) {
            throw new Error('Microphone API unavailable in this window')
          }
          await loadEngine()
          await startOnnxMic()
        } catch (error) {
          if (!cancelled && !windowsRef.current) {
            setStatus('error')
            cbRef.current.onError?.(error instanceof Error ? error.message : String(error))
          } else if (!cancelled && windowsRef.current) {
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
      confirmingRef.current = false
      engineRef.current = null
      if (engine) void engine.stop().catch(() => undefined)
      setStatus('idle')
    }
  }, [enabled])

  return { status, pause, resume }
}
