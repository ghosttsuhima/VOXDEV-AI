import React, { useEffect, useRef } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { WebLinksAddon } from '@xterm/addon-web-links'
import '@xterm/xterm/css/xterm.css'

interface IdeTerminalProps {
  sessionKey: string
  cwd: string
  active: boolean
  /** When set, write this command + Enter once the PTY is ready (or immediately if already ready). */
  runCommand?: string | null
  /** Changes on every Run click so the same command can be re-delivered. */
  runId?: number | null
  onRunCommandConsumed?: () => void
  onReady?: (sessionId: string) => void
  onExit?: () => void
}

export const IdeTerminal: React.FC<IdeTerminalProps> = ({
  sessionKey,
  cwd,
  active,
  runCommand,
  runId = null,
  onRunCommandConsumed,
  onReady,
  onExit
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const termRef = useRef<Terminal | null>(null)
  const fitRef = useRef<FitAddon | null>(null)
  const ptyIdRef = useRef<string | null>(null)
  const pendingRunRef = useRef<string | null>(null)
  const onRunConsumedRef = useRef(onRunCommandConsumed)
  const onReadyRef = useRef(onReady)
  const onExitRef = useRef(onExit)
  onRunConsumedRef.current = onRunCommandConsumed
  onReadyRef.current = onReady
  onExitRef.current = onExit

  const refit = (): void => {
    const fit = fitRef.current
    const term = termRef.current
    if (!fit || !term) return
    try {
      fit.fit()
      term.scrollToBottom()
      term.focus()
      const id = ptyIdRef.current
      const dims = fit.proposeDimensions()
      if (id && dims) {
        window.electronAPI?.terminalResize?.({ id, cols: dims.cols, rows: dims.rows })
      }
    } catch {
      /* ignore */
    }
  }

  const flushPendingRun = (): boolean => {
    const command = pendingRunRef.current
    const id = ptyIdRef.current
    const api = window.electronAPI
    if (!command || !id || !api?.terminalWrite) return false
    pendingRunRef.current = null
    refit()
    // Break any hung PowerShell `>>` prompt, then submit the Run line on THIS session only.
    api.terminalWrite({ id, data: '\u0003' })
    window.setTimeout(() => {
      // Re-read id in case the session was recreated; never write to another tab's PTY.
      const liveId = ptyIdRef.current
      if (!liveId || liveId !== id) return
      api.terminalWrite?.({ id: liveId, data: `${command}\r` })
      try {
        const w = window as Window & {
          __voxdevLastRun?: { command: string; at: number; termKey: string; ptyId: string }
        }
        w.__voxdevLastRun = { command, at: Date.now(), termKey: sessionKey, ptyId: liveId }
      } catch {
        /* ignore */
      }
      refit()
      onRunConsumedRef.current?.()
    }, 120)
    return true
  }

  useEffect(() => {
    if (!containerRef.current) return

    const term = new Terminal({
      convertEol: true,
      cursorBlink: true,
      fontFamily: 'Consolas, "Courier New", monospace',
      fontSize: 12,
      theme: {
        background: '#121212',
        foreground: '#d4d4d4',
        cursor: '#e5e5e5',
        selectionBackground: '#264f78'
      }
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.loadAddon(new WebLinksAddon())
    term.open(containerRef.current)
    fit.fit()

    termRef.current = term
    fitRef.current = fit

    let disposed = false
    let unsubData: (() => void) | undefined
    let unsubExit: (() => void) | undefined

    const start = async (): Promise<void> => {
      const api = window.electronAPI
      if (!api?.terminalCreate || !api.terminalWrite || !api.onTerminalData || !api.onTerminalExit) {
        term.writeln('Terminal IPC is unavailable outside the Electron app.')
        return
      }

      const dims = fit.proposeDimensions()
      try {
        const created = await api.terminalCreate({
          cwd,
          cols: dims?.cols ?? 80,
          rows: dims?.rows ?? 24
        })
        if (disposed) {
          api.terminalKill?.({ id: created.id })
          return
        }

        ptyIdRef.current = created.id
        onReadyRef.current?.(created.id)
        // Deliver any Run that arrived while the PTY was still starting.
        flushPendingRun()

        unsubData = api.onTerminalData((payload) => {
          if (payload.id !== created.id) return
          term.write(payload.data)
          try {
            const w = window as Window & { __voxdevTermOut?: string }
            w.__voxdevTermOut = `${w.__voxdevTermOut || ''}${payload.data}`.slice(-8000)
          } catch {
            /* ignore */
          }
        })
        unsubExit = api.onTerminalExit((payload) => {
          if (payload.id !== created.id) return
          term.writeln(`\r\n[Process exited with code ${payload.exitCode}]`)
          ptyIdRef.current = null
          onExitRef.current?.()
        })

        term.onData((data) => {
          const id = ptyIdRef.current
          if (id) api.terminalWrite?.({ id, data })
        })
      } catch (error) {
        term.writeln(
          `\r\n[VOXDEV] Terminal failed to start: ${error instanceof Error ? error.message : String(error)}`
        )
      }
    }

    void start()

    const observer = new ResizeObserver(() => {
      try {
        fit.fit()
        const id = ptyIdRef.current
        const dims = fit.proposeDimensions()
        if (id && dims) {
          window.electronAPI?.terminalResize?.({ id, cols: dims.cols, rows: dims.rows })
        }
      } catch {
        /* terminal may be disposed */
      }
    })
    observer.observe(containerRef.current)

    return () => {
      disposed = true
      observer.disconnect()
      unsubData?.()
      unsubExit?.()
      const id = ptyIdRef.current
      if (id) window.electronAPI?.terminalKill?.({ id })
      ptyIdRef.current = null
      term.dispose()
      termRef.current = null
      fitRef.current = null
    }
    // Recreate only when the session key changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionKey])

  useEffect(() => {
    if (!active) return
    // Active tab must paint: fit after layout (hidden→visible).
    const t0 = window.requestAnimationFrame(() => {
      refit()
      window.setTimeout(refit, 50)
    })
    return () => window.cancelAnimationFrame(t0)
  }, [active])

  // Keep a stable pending command; do not depend on unstable callback identities.
  useEffect(() => {
    if (!runCommand || runId == null) return
    pendingRunRef.current = runCommand
    if (flushPendingRun()) return
    // Poll briefly in case the PTY is still starting (panel just opened).
    let tries = 0
    const timer = window.setInterval(() => {
      tries += 1
      if (flushPendingRun() || tries >= 50) {
        window.clearInterval(timer)
      }
    }, 100)
    return () => window.clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runCommand, runId])

  return <div className="iwp-xterm-host" ref={containerRef} data-session={sessionKey} />
}

export default IdeTerminal
