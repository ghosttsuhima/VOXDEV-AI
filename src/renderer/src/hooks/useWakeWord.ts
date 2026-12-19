import { useCallback, useEffect, useRef, useState } from 'react'
import { WakeWordEngine, type WakeWordDetectPayload } from 'openwakeword-wasm-browser'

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

// Assets live in public/openwakeword (models + ort wasm/mjs shims copied from
// node_modules) — offline, no CDN. Relative base keeps file:// builds working.
const ASSET_BASE = import.meta.env.DEV ? '/' : './'

/**
 * "Hey Voxdev" wake word on the mic (openwakeword-wasm-browser + onnxruntime-web).
 * Assets are served from public/openwakeword (models + ort wasm) so no CDN is needed.
 * pause() releases the mic for STT; resume() restarts detection (models stay loaded).
 */
export function useWakeWord({ enabled = true, onDetected, onError }: UseWakeWordOptions = {}): {
  status: WakeWordStatus
  pause: () => Promise<void>
  resume: () => Promise<void>
} {
  const [status, setStatus] = useState<WakeWordStatus>('idle')
  const engineRef = useRef<WakeWordEngine | null>(null)
  const loadedRef = useRef(false)
  const startedRef = useRef(false)
  const pausedRef = useRef(false)
  const resumeWantedRef = useRef(false)
  const lastDetectAt = useRef(0)
  const ignoreUntil = useRef(0)
  const opChain = useRef(Promise.resolve())
  const cbRef = useRef({ onDetected, onError })
  useEffect(() => {
    cbRef.current = { onDetected, onError }
  })

  const enqueue = useCallback((fn: () => Promise<void>) => {
    const next = opChain.current.then(fn, fn)
    opChain.current = next.then(
      () => undefined,
      () => undefined
    )
    return next
  }, [])

  const pause = useCallback(async () => {
    pausedRef.current = true
    resumeWantedRef.current = false
    await enqueue(async () => {
      const engine = engineRef.current
      if (engine && startedRef.current) {
        startedRef.current = false
        try {
          await engine.stop()
        } catch {
          /* already stopped */
        }
      }
      setStatus((s) => (s === 'error' ? s : 'paused'))
    })
  }, [enqueue])

  const resume = useCallback(async () => {
    pausedRef.current = false
    resumeWantedRef.current = true
    await enqueue(async () => {
      if (pausedRef.current) return
      const engine = engineRef.current
      if (!engine || startedRef.current) return
      if (!loadedRef.current) {
        setStatus('loading')
        return
      }
      try {
        await engine.start()
        if (pausedRef.current) {
          startedRef.current = false
          try {
            await engine.stop()
          } catch {
            /* already stopped */
          }
          setStatus((s) => (s === 'error' ? s : 'paused'))
          return
        }
        startedRef.current = true
        ignoreUntil.current = Date.now() + 350
        setStatus('listening')
      } catch (error) {
        setStatus('error')
        cbRef.current.onError?.(error instanceof Error ? error.message : String(error))
      }
    })
  }, [enqueue])

  useEffect(() => {
    if (!enabled) return undefined

    let cancelled = false
    const engine = new WakeWordEngine({
      keywords: WAKE_KEYWORDS,
      modelFiles: MODEL_FILES,
      baseAssetUrl: `${ASSET_BASE}openwakeword/models`,
      ortWasmPath: `${ASSET_BASE}openwakeword/ort/`,
      detectionThreshold: 0.42,
      cooldownMs: 1800
    })
    engineRef.current = engine

    const offDetect = engine.on('detect', (payload) => {
      const now = Date.now()
      if (pausedRef.current || now < ignoreUntil.current) return
      if (now - lastDetectAt.current < 1800) return
      lastDetectAt.current = now
      cbRef.current.onDetected?.(payload)
    })
    const offError = engine.on('error', (error) => {
      setStatus('error')
      cbRef.current.onError?.(error instanceof Error ? error.message : String(error))
    })

    const bootTimer = setTimeout(() => {
      void (async () => {
        try {
          if (!navigator.mediaDevices?.getUserMedia) {
            throw new Error('Microphone API unavailable in this window')
          }
          setStatus('loading')
          await engine.load()
          if (cancelled) return
          loadedRef.current = true
          await enqueue(async () => {
            if (cancelled) return
            if (pausedRef.current && !resumeWantedRef.current) {
              setStatus('paused')
              return
            }
            pausedRef.current = false
            await engine.start()
            if (cancelled) {
              startedRef.current = false
              try {
                await engine.stop()
              } catch {
                /* already stopped */
              }
              return
            }
            if (pausedRef.current) {
              startedRef.current = false
              try {
                await engine.stop()
              } catch {
                /* already stopped */
              }
              setStatus((s) => (s === 'error' ? s : 'paused'))
              return
            }
            startedRef.current = true
            ignoreUntil.current = Date.now() + 350
            setStatus('listening')
          })
        } catch (error) {
          if (!cancelled) {
            setStatus('error')
            cbRef.current.onError?.(error instanceof Error ? error.message : String(error))
          }
        }
      })()
    }, 0)

    return () => {
      cancelled = true
      clearTimeout(bootTimer)
      offDetect()
      offError()
      loadedRef.current = false
      startedRef.current = false
      pausedRef.current = false
      resumeWantedRef.current = false
      engineRef.current = null
      void engine.stop().catch(() => undefined)
      setStatus('idle')
    }
  }, [enabled, enqueue])

  return { status, pause, resume }
}
