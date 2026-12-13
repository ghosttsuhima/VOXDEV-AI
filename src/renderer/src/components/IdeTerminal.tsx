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
  onRunCommandConsumed?: () => void
  onReady?: (sessionId: string) => void
  onExit?: () => void
}

export const IdeTerminal: React.FC<IdeTerminalProps> = ({
  sessionKey,
  cwd,
  active,
  runCommand,
  onRunCommandConsumed,
  onReady,
  onExit
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const termRef = useRef<Terminal | null>(null)
  const fitRef = useRef<FitAddon | null>(null)
  const ptyIdRef = useRef<string | null>(null)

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
      onReady?.(created.id)

      unsubData = api.onTerminalData((payload) => {
        if (payload.id === created.id) term.write(payload.data)
      })
      unsubExit = api.onTerminalExit((payload) => {
        if (payload.id !== created.id) return
        term.writeln(`\r\n[Process exited with code ${payload.exitCode}]`)
        ptyIdRef.current = null
        onExit?.()
      })

      term.onData((data) => {
        const id = ptyIdRef.current
        if (id) api.terminalWrite?.({ id, data })
      })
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
    const fit = fitRef.current
    const term = termRef.current
    if (!fit || !term) return
    requestAnimationFrame(() => {
      try {
        fit.fit()
        term.focus()
        const id = ptyIdRef.current
        const dims = fit.proposeDimensions()
        if (id && dims) {
          window.electronAPI?.terminalResize?.({ id, cols: dims.cols, rows: dims.rows })
        }
      } catch {
        /* ignore */
      }
    })
  }, [active])

  useEffect(() => {
    if (!runCommand) return undefined
    const id = ptyIdRef.current
    const api = window.electronAPI
    if (!id || !api?.terminalWrite) {
      // PTY not ready yet — retry shortly.
      const timer = window.setTimeout(() => {
        const retryId = ptyIdRef.current
        if (retryId && runCommand) {
          api?.terminalWrite?.({ id: retryId, data: `${runCommand}\r` })
          onRunCommandConsumed?.()
        }
      }, 400)
      return () => window.clearTimeout(timer)
    }
    api.terminalWrite({ id, data: `${runCommand}\r` })
    onRunCommandConsumed?.()
    return undefined
  }, [runCommand, onRunCommandConsumed])

  return <div className="iwp-xterm-host" ref={containerRef} data-session={sessionKey} />
}

export default IdeTerminal
