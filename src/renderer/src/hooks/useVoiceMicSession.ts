import { useCallback, useEffect, useRef, type MutableRefObject } from 'react'

export type VoiceMicRole = 'home' | 'ide'

export type VoiceMicState = {
  ownerId: number | null
  role: VoiceMicRole | null
}

type UseVoiceMicSessionOptions = {
  role: VoiceMicRole
  onForeignHold: () => void
  onForeignRelease: () => void
}

/**
 * Cross-window mic lock. Home and IDE share one owner in the main process.
 * Wake uses steal:false so a second window cannot grab an active conversation.
 * A mic click uses steal:true so the window the user is speaking to can take over.
 */
export function useVoiceMicSession({
  role,
  onForeignHold,
  onForeignRelease
}: UseVoiceMicSessionOptions): {
  claim: (steal?: boolean) => Promise<boolean>
  release: () => Promise<void>
  foreignHoldRef: MutableRefObject<boolean>
} {
  const myIdRef = useRef<number | null>(null)
  const foreignHoldRef = useRef(false)
  const holdCb = useRef(onForeignHold)
  const releaseCb = useRef(onForeignRelease)
  holdCb.current = onForeignHold
  releaseCb.current = onForeignRelease

  const applyState = useCallback((state: VoiceMicState): void => {
    const myId = myIdRef.current
    if (myId == null) return
    const foreign = state.ownerId != null && state.ownerId !== myId
    if (foreign) {
      const wasHeld = foreignHoldRef.current
      foreignHoldRef.current = true
      if (!wasHeld) holdCb.current()
      return
    }
    if (foreignHoldRef.current) {
      foreignHoldRef.current = false
      releaseCb.current()
    }
  }, [])

  const claim = useCallback(
    async (steal = true): Promise<boolean> => {
      const api = window.electronAPI
      if (!api?.voiceClaimMic) return true
      if (myIdRef.current == null && api.voiceMicId) {
        myIdRef.current = await api.voiceMicId()
      }
      const result = await api.voiceClaimMic({ role, steal })
      applyState(result)
      return result.ok
    },
    [applyState, role]
  )

  const release = useCallback(async (): Promise<void> => {
    const api = window.electronAPI
    if (!api?.voiceReleaseMic) return
    const state = await api.voiceReleaseMic()
    applyState(state)
  }, [applyState])

  useEffect(() => {
    let cancelled = false
    const api = window.electronAPI
    const boot = async (): Promise<void> => {
      if (api?.voiceMicId) myIdRef.current = await api.voiceMicId()
      if (cancelled) return
      if (api?.voiceMicState) applyState(await api.voiceMicState())
    }
    void boot()
    const off = api?.onVoiceMicChanged?.((state) => {
      applyState(state)
    })
    return () => {
      cancelled = true
      off?.()
      void api?.voiceReleaseMic?.()
    }
  }, [applyState])

  return { claim, release, foreignHoldRef }
}
