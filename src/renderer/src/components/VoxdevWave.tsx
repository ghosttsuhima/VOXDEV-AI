import React, { useEffect, useRef } from 'react'

export type VoiceState = 'idle' | 'listening' | 'speaking'

type VoxdevWaveProps = {
  state: VoiceState
  onClick?: () => void
  /** Circle diameter. Matches the composer mic button at 30. */
  size?: number
}

const WAVES = [
  { color: 'rgba(255, 255, 255, 0.25)', width: 2.0, amp: 0.48, freq: 3, dir: 1, phaseOffset: 0.9, speed: 0.7 },
  { color: 'rgba(255, 255, 255, 0.55)', width: 2.6, amp: 0.72, freq: 3, dir: -1, phaseOffset: 0.4, speed: 0.9 },
  { color: 'rgba(255, 255, 255, 0.85)', width: 3.4, amp: 0.86, freq: 3, dir: 1, phaseOffset: 0.0, speed: 1.05 },
  { color: '#ffffff', width: 4.2, amp: 1.0, freq: 3, dir: -1, phaseOffset: 0.0, speed: 1.15 }
] as const

export const VoxdevWave: React.FC<VoxdevWaveProps> = ({ state, onClick, size = 30 }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const stateRef = useRef<VoiceState>(state)
  stateRef.current = state

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const dpr = window.devicePixelRatio || 1
    canvas.width = size * dpr
    canvas.height = size * dpr
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

    let currentAmp = 0.65
    let currentSpeed = 0
    let phase = 0
    let rafId = 0
    const strokeScale = size / 90

    const draw = (): void => {
      const s = stateRef.current
      const targetAmp = s === 'idle' ? 0.65 : s === 'listening' ? 0.85 : 1.0
      const targetSpeed = s === 'idle' ? 0 : s === 'listening' ? 0.045 : 0.075

      currentAmp += (targetAmp - currentAmp) * 0.08
      currentSpeed += (targetSpeed - currentSpeed) * 0.08
      phase += currentSpeed

      ctx.clearRect(0, 0, size, size)
      ctx.save()
      ctx.beginPath()
      ctx.arc(size / 2, size / 2, size / 2 - 0.5, 0, Math.PI * 2)
      ctx.clip()

      const cy = size / 2
      const padX = size * 0.16
      const drawW = size - padX * 2
      const maxH = size * 0.28
      const steps = 64

      for (const wave of WAVES) {
        ctx.beginPath()
        ctx.strokeStyle = wave.color
        ctx.lineWidth = Math.max(0.7, wave.width * strokeScale)
        ctx.lineCap = 'round'
        ctx.lineJoin = 'round'

        for (let i = 0; i <= steps; i++) {
          const t = i / steps
          const x = padX + t * drawW
          const envelope = Math.pow(Math.sin(Math.PI * t), 2.1)
          const dynamicPhase = s === 'idle' ? 0 : phase * wave.speed * wave.dir
          const yOffset =
            Math.sin(t * Math.PI * wave.freq + wave.phaseOffset + dynamicPhase) *
            envelope *
            maxH *
            wave.amp *
            currentAmp *
            wave.dir

          const y = cy + yOffset
          if (i === 0) ctx.moveTo(x, y)
          else ctx.lineTo(x, y)
        }
        ctx.stroke()
      }

      ctx.restore()
      rafId = requestAnimationFrame(draw)
    }

    rafId = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(rafId)
  }, [size])

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="VOXDEV Voice Assistant"
      style={{
        width: size,
        height: size,
        padding: 0,
        border: 0,
        borderRadius: '50%',
        background: '#111111',
        boxShadow: 'inset 0 0 0 1px rgba(255, 255, 255, 0.16)',
        cursor: 'pointer',
        flexShrink: 0,
        overflow: 'hidden',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        alignSelf: 'center'
      }}
    >
      <canvas ref={canvasRef} style={{ width: size, height: size, display: 'block' }} />
    </button>
  )
}
