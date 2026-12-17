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

/** Normalize clipboard newlines for a Windows PTY (CR). */
function normalizePaste(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/\n/g, '\r')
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

  const writePty = (data: string): void => {
    const id = ptyIdRef.current
    if (!id) return
    window.electronAPI?.terminalWrite?.({ id, data })
  }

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
      // Match VS Code terminal: right-click selects word; scrollback for clear UX.
      rightClickSelectsWord: true,
      scrollback: 5000,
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

    const applyTerminalAppearance = (): void => {
      const cs = getComputedStyle(document.documentElement)
      const fontSize = Number.parseInt(cs.getPropertyValue('--vox-code-font-size'), 10) || 12
      const fontFamily = cs.getPropertyValue('--vox-font-code').trim() || 'Consolas, monospace'
      term.options.fontSize = fontSize
      term.options.fontFamily = fontFamily
      term.options.theme = {
        background: cs.getPropertyValue('--vox-terminal').trim() || '#121212',
        foreground: cs.getPropertyValue('--vox-text').trim() || '#d4d4d4',
        cursor: cs.getPropertyValue('--vox-accent').trim() || '#e5e5e5',
        selectionBackground: '#264f78'
      }
      fit.fit()
    }
    applyTerminalAppearance()
    window.addEventListener('vox-appearance', applyTerminalAppearance)

    /**
     * VS Code–like terminal shortcuts:
     * - Ctrl+C: copy when selection, else SIGINT (\x03)
     * - Ctrl+V / Ctrl+Shift+V: paste
     * - Ctrl+L: clear (form feed)
     * - Ctrl+Break / Ctrl+Pause: interrupt
     * Return false = xterm skips encoding (we handled it / let browser copy).
     * Return true = xterm handles normally (e.g. Ctrl+C → \x03).
     */
    term.attachCustomKeyEventHandler((ev) => {
      if (ev.type !== 'keydown') return true
      const ctrl = ev.ctrlKey || ev.metaKey
      const code = ev.code

      // Ctrl+C / Cmd+C — copy selection, otherwise interrupt
      if (ctrl && !ev.altKey && !ev.shiftKey && code === 'KeyC') {
        if (term.hasSelection()) {
          const selected = term.getSelection()
          if (selected) {
            void navigator.clipboard?.writeText(selected).catch(() => {
              try {
                document.execCommand('copy')
              } catch {
                /* ignore */
              }
            })
          }
          return false
        }
        // Explicitly send ETX so interrupt works even if the key was partially eaten.
        writePty('\u0003')
        try {
          const w = window as Window & { __voxdevTermKey?: string }
          w.__voxdevTermKey = 'ctrl-c-interrupt'
        } catch {
          /* ignore */
        }
        return false
      }

      // Ctrl+Shift+C — always interrupt (VS Code alternate)
      if (ctrl && ev.shiftKey && !ev.altKey && code === 'KeyC') {
        writePty('\u0003')
        return false
      }

      // Ctrl+V / Ctrl+Shift+V — paste
      if (ctrl && !ev.altKey && code === 'KeyV') {
        ev.preventDefault()
        void (async () => {
          try {
            const text = await navigator.clipboard.readText()
            if (text) writePty(normalizePaste(text))
          } catch {
            /* clipboard permission / empty */
          }
        })()
        try {
          const w = window as Window & { __voxdevTermKey?: string }
          w.__voxdevTermKey = 'ctrl-v-paste'
        } catch {
          /* ignore */
        }
        return false
      }

      // Ctrl+L — clear screen (form feed), like bash/PowerShell hosts in VS Code
      if (ctrl && !ev.altKey && !ev.shiftKey && code === 'KeyL') {
        writePty('\u000c')
        try {
          const w = window as Window & { __voxdevTermKey?: string }
          w.__voxdevTermKey = 'ctrl-l-clear'
        } catch {
          /* ignore */
        }
        return false
      }

      // Ctrl+A — go to start of line (readline); let xterm encode (return true).
      // Ctrl+Break / Pause — interrupt
      if (ctrl && (code === 'Pause' || code === 'Cancel')) {
        writePty('\u0003')
        return false
      }

      return true
    })

    // Keep focus on the terminal when the user clicks the panel.
    const onMouseDown = (): void => {
      term.focus()
    }
    containerRef.current.addEventListener('mousedown', onMouseDown)

    // Middle-click / some hosts paste on mouseup — support Electron paste event too.
    const onPaste = (e: ClipboardEvent): void => {
      const text = e.clipboardData?.getData('text')
      if (!text) return
      e.preventDefault()
      writePty(normalizePaste(text))
    }
    containerRef.current.addEventListener('paste', onPaste)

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
      window.removeEventListener('vox-appearance', applyTerminalAppearance)
      observer.disconnect()
      containerRef.current?.removeEventListener('mousedown', onMouseDown)
      containerRef.current?.removeEventListener('paste', onPaste)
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

  return (
    <div
      className="iwp-xterm-host"
      ref={containerRef}
      data-session={sessionKey}
      data-terminal-shortcuts="vscode-like"
    />
  )
}

export default IdeTerminal
