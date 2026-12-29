import React, { useEffect, useRef, useState } from 'react'

interface WorkbenchEmbedProps {
  folderPath: string
  visible: boolean
  /** Absolute path of a file the VOXDEV Explorer wants opened in the engine editor. */
  openFilePath?: string | null
  /** Bumps on every Explorer click so the same path can reopen (e.g. README after index.js). */
  openSeq?: number
  onReady?: () => void
  /** True once the guest editor has painted file content (or CLI open finished). */
  onContentReady?: (ready: boolean) => void
  onFailed?: (message: string) => void
}

type WebviewElement = HTMLElement & {
  src: string
  executeJavaScript: (code: string, userGesture?: boolean) => Promise<unknown>
  insertCSS: (css: string) => Promise<string>
  setZoomFactor?: (factor: number) => void
  setZoomLevel?: (level: number) => void
  getZoomFactor?: () => number
  addEventListener: HTMLElement['addEventListener']
  removeEventListener: HTMLElement['removeEventListener']
}

type OpenSnap = {
  ok?: boolean
  active?: boolean
  hasEditor?: boolean
  hasLines?: boolean
  tabs?: string[]
  lines?: string
}

const CHROME_BOOT_JS = `
(() => {
  if (!window.__voxdevNativeFill4) {
  window.__voxdevNativeFill4 = true;
  const HIDE = '.part.activitybar, .part.sidebar, .part.titlebar, .part.statusbar, .part.auxiliarybar, .part.panel, .chat-welcome-view, .interactive-session, .monaco-sash, .minimap';
  const CHROME_VIEW = ':scope > .part.titlebar, :scope > .part.statusbar, :scope > .part.activitybar, :scope > .part.sidebar, :scope > .part.panel, :scope > .part.auxiliarybar, :scope > .part.banner';
  const pin = (el) => {
    if (!(el instanceof HTMLElement)) return;
    el.style.setProperty('position', 'absolute', 'important');
    el.style.setProperty('left', '0px', 'important');
    el.style.setProperty('top', '0px', 'important');
    el.style.setProperty('right', '0px', 'important');
    el.style.setProperty('bottom', '0px', 'important');
    el.style.setProperty('width', '100%', 'important');
    el.style.setProperty('height', '100%', 'important');
    el.style.setProperty('margin', '0', 'important');
    el.style.setProperty('min-width', '0', 'important');
    el.style.setProperty('max-width', 'none', 'important');
    el.style.setProperty('transform', 'none', 'important');
    el.style.setProperty('border', '0', 'important');
    el.style.setProperty('box-shadow', 'none', 'important');
  };
  const collapse = (el) => {
    if (!(el instanceof HTMLElement)) return;
    el.style.setProperty('display', 'none', 'important');
    el.style.setProperty('width', '0px', 'important');
    el.style.setProperty('height', '0px', 'important');
    el.style.setProperty('min-width', '0px', 'important');
    el.style.setProperty('max-width', '0px', 'important');
    el.style.setProperty('visibility', 'hidden', 'important');
    el.style.setProperty('pointer-events', 'none', 'important');
  };
  // Soft nudge only — never force Monaco overflow-guard/scrollable sizes (that paints black).
  const nudgeLayout = () => {
    try { window.dispatchEvent(new Event('resize')); } catch (_) {}
    try {
      document.querySelectorAll('.monaco-editor').forEach((node) => {
        const ed = node;
        // Monaco stores layout on the DOM node in some builds.
        if (ed && typeof ed.__vscodeEditorLayout === 'function') ed.__vscodeEditorLayout();
      });
    } catch (_) {}
  };
  const fill = () => {
    if (window.__voxdevFillPaused) return;
    document.querySelectorAll(HIDE).forEach(collapse);
    // Hide empty-state watermark only after we have a real editor with lines.
    const hasLines = !!document.querySelector('.monaco-editor .view-line');
    document.querySelectorAll('.editor-group-watermark').forEach((el) => {
      if (hasLines) collapse(el);
      else if (el instanceof HTMLElement) {
        el.style.removeProperty('display');
        el.style.removeProperty('visibility');
      }
    });
    document.querySelectorAll('.split-view-view').forEach((view) => {
      if (!(view instanceof HTMLElement)) return;
      if (view.querySelector(CHROME_VIEW)) collapse(view);
    });
    const editor = document.querySelector('.part.editor');
    if (!editor) return;
    pin(editor);
    const content = editor.querySelector(':scope > .content');
    if (content) pin(content);
    let el = editor.parentElement;
    while (el && el !== document.body) {
      if (el.classList && el.classList.contains('split-view-view')) pin(el);
      el = el.parentElement;
    }
    nudgeLayout();
  };
  window.__voxdevFill = fill;
  fill();
  let n = 0;
  const timer = setInterval(() => {
    fill();
    n += 1;
    if (n > 80) clearInterval(timer);
  }, 200);
  window.addEventListener('resize', fill);
  }

  const openOne = async (full, base) => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const fire = (opts) => document.dispatchEvent(new KeyboardEvent('keydown', Object.assign({ bubbles: true, cancelable: true, composed: true }, opts)));
    const labelOf = (el) => (el.getAttribute('aria-label') || el.textContent || '').replace(/\\\\/g, '/').trim();
    const matchesBase = (label) => {
      const leaf = (label.split(/[/\\\\]/).pop() || label).trim();
      return leaf === base || label === base || label.endsWith('/' + base) || label.endsWith('\\\\' + base);
    };
    const contentVisible = () => {
      const lines = Array.from(document.querySelectorAll('.monaco-editor .view-line')).map((n) => n.textContent || '').join('');
      const hasEditor = !!document.querySelector('.monaco-editor');
      const active = document.querySelector('.tabs-container .tab.active, .tab.active');
      const tabOk = !!(active && matchesBase(labelOf(active)));
      return {
        ok: hasEditor && (tabOk || lines.trim().length > 0),
        active: tabOk,
        hasEditor,
        hasLines: lines.trim().length > 0,
        tabs: Array.from(document.querySelectorAll('.tabs-container .tab, .tab')).map((t) => (t.textContent || '').trim()),
        lines: lines.slice(0, 200)
      };
    };
    const waitContent = async (ms = 700) => {
      const start = performance.now();
      let last = contentVisible();
      while (performance.now() - start < ms) {
        last = contentVisible();
        if (last.ok) return last;
        await sleep(30);
      }
      return last;
    };

    // Already showing this file — just nudge layout.
    {
      const now = contentVisible();
      if (now.ok) {
        try { window.__voxdevFill?.(); } catch (_) {}
        return now;
      }
    }

    const existingTab = Array.from(document.querySelectorAll('.tabs-container .tab, .tab')).find((t) => matchesBase(labelOf(t)));
    if (existingTab) {
      existingTab.click();
      const snapped = await waitContent(900);
      if (snapped.ok) {
        try { window.__voxdevFill?.(); } catch (_) {}
        return snapped;
      }
    }

    // Keep fill running — pausing it during open left a blank black editor.
    let match = null;
    for (let attempt = 0; attempt < 6 && !match; attempt++) {
      const rows = Array.from(document.querySelectorAll('.monaco-list-row'));
      match = rows.find((r) => matchesBase(labelOf(r)) || labelOf(r).includes(full) || labelOf(r).endsWith(base)) || null;
      if (!match) await sleep(50);
    }
    if (match) {
      match.click();
      match.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, view: window }));
      const snapped = await waitContent(800);
      if (snapped.ok) {
        try { window.__voxdevFill?.(); window.dispatchEvent(new Event('resize')); } catch (_) {}
        return snapped;
      }
    }

    fire({ key: 'p', code: 'KeyP', ctrlKey: true, keyCode: 80, which: 80 });
    let input = null;
    for (let i = 0; i < 10; i++) {
      await sleep(30);
      input = document.querySelector('.quick-input-widget input, .monaco-inputbox input, .quick-input-box input');
      if (input instanceof HTMLInputElement) break;
    }
    if (input instanceof HTMLInputElement) {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
      setter?.call(input, base);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.focus();
      await sleep(100);
      const picks = Array.from(document.querySelectorAll('.quick-input-list .monaco-list-row, .quick-input-widget .monaco-list-row'));
      const pick = picks.find((row) => matchesBase(labelOf(row)) || labelOf(row).includes(base));
      if (pick) pick.click();
      else fire({ key: 'Enter', code: 'Enter', keyCode: 13, which: 13 });
      const snapped = await waitContent(800);
      fire({ key: 'Escape', code: 'Escape', keyCode: 27, which: 27 });
      try { window.__voxdevFill?.(); window.dispatchEvent(new Event('resize')); } catch (_) {}
      if (snapped.ok) return snapped;
    }
    try { window.__voxdevFill?.(); window.dispatchEvent(new Event('resize')); } catch (_) {}
    return contentVisible();
  };

  window.__voxdevOpenChain = window.__voxdevOpenChain || Promise.resolve();
  window.__voxdevOpenFile = (full, base) => {
    const run = window.__voxdevOpenChain.then(async () => {
      let last = await openOne(full, base);
      if (last && last.ok) return last;
      await new Promise((r) => setTimeout(r, 350));
      last = await openOne(full, base);
      return last;
    });
    window.__voxdevOpenChain = run.catch(() => undefined);
    return run;
  };

  window.__voxdevContentProbe = () => {
    const lines = Array.from(document.querySelectorAll('.monaco-editor .view-line')).map((n) => n.textContent || '').join('\\n');
    return {
      hasWorkbench: !!document.querySelector('.monaco-workbench'),
      hasEditor: !!document.querySelector('.monaco-editor'),
      hasLines: lines.trim().length > 0,
      linePreview: lines.slice(0, 120),
      tabs: Array.from(document.querySelectorAll('.tabs-container .tab, .tab')).map((t) => (t.textContent || '').trim()).slice(0, 12)
    };
  };
})();
`

/**
 * Full editor engine guest. Activity bar / sidebar stay hidden — VOXDEV Explorer
 * is the project panel; this surface is code-only.
 */
export const WorkbenchEmbed: React.FC<WorkbenchEmbedProps> = ({
  folderPath,
  visible,
  openFilePath,
  openSeq = 0,
  onReady,
  onContentReady,
  onFailed
}) => {
  const [status, setStatus] = useState('Starting VOXDEV editor engine…')
  const [error, setError] = useState<string | null>(null)
  const [url, setUrl] = useState<string | null>(null)
  const [contentReady, setContentReady] = useState(false)
  const hostRef = useRef<HTMLDivElement | null>(null)
  const webviewRef = useRef<WebviewElement | null>(null)
  const startIdRef = useRef(0)
  const readyRef = useRef(false)
  const lastOpenedRef = useRef<string | null>(null)
  const openQueueRef = useRef<Promise<unknown>>(Promise.resolve())
  const openingRef = useRef(false)
  const openFilePathRef = useRef<string | null | undefined>(openFilePath)
  const openSeqRef = useRef(openSeq)
  const onReadyRef = useRef(onReady)
  const onContentReadyRef = useRef(onContentReady)
  const onFailedRef = useRef(onFailed)
  openFilePathRef.current = openFilePath
  openSeqRef.current = openSeq
  onReadyRef.current = onReady
  onContentReadyRef.current = onContentReady
  onFailedRef.current = onFailed

  useEffect(() => {
    onContentReadyRef.current?.(contentReady)
  }, [contentReady])

  // Electron <webview> paints above HTML; hide the guest until a disk file is
  // actually open so HostMonacoFallback is what the user sees for Untitled.
  const guestVisible = contentReady && Boolean(openFilePath)
  useEffect(() => {
    const host = hostRef.current
    const webview = webviewRef.current as unknown as HTMLElement | null
    const show = guestVisible
    for (const el of [host, webview]) {
      if (!el) continue
      try {
        if (show) {
          el.style.removeProperty('visibility')
          el.style.removeProperty('opacity')
          el.style.removeProperty('pointer-events')
        } else {
          el.style.setProperty('visibility', 'hidden', 'important')
          el.style.setProperty('opacity', '0', 'important')
          el.style.setProperty('pointer-events', 'none', 'important')
        }
      } catch {
        /* ignore */
      }
    }
  }, [guestVisible, url])

  const enqueueOpen = (webview: WebviewElement, filePath: string, key: string): void => {
    if (openingRef.current && lastOpenedRef.current === key) return
    const name = filePath.replace(/^.*[/\\]/, '') || 'file'
    const full = JSON.stringify(filePath.replace(/\\/g, '/'))
    const base = JSON.stringify(name)
    // Host Monaco already shows this file — never leave a stuck "Opening…" banner.
    setContentReady(false)
    setStatus('')
    openingRef.current = true
    openQueueRef.current = openQueueRef.current
      .catch(() => undefined)
      .then(async () => {
        // Kick open in the guest without awaiting the long promise (keeps UI/CDP alive).
        try {
          await webview.executeJavaScript(
            `(async () => {
              window.__voxdevLastOpen = null;
              if (typeof window.__voxdevOpenFile === 'function') {
                window.__voxdevOpenFile(${full}, ${base}).then((r) => { window.__voxdevLastOpen = r; }).catch(() => {});
              }
              return true;
            })()`,
            true
          )
        } catch {
          /* poll anyway */
        }

        for (let i = 0; i < 40; i++) {
          await new Promise((r) => window.setTimeout(r, 150))
          let probe: OpenSnap | undefined
          try {
            probe = (await webview.executeJavaScript(
              `window.__voxdevLastOpen || (window.__voxdevContentProbe ? window.__voxdevContentProbe() : null)`,
              true
            )) as OpenSnap | undefined
          } catch {
            continue
          }
          if (probe?.ok || probe?.hasLines) {
            lastOpenedRef.current = key
            setContentReady(true)
            setStatus('')
            window.setTimeout(() => {
              void webview.executeJavaScript(
                `(() => { try { window.__voxdevFill?.(); window.dispatchEvent(new Event('resize')); } catch (_) {} })()`,
                true
              )
            }, 80)
            return probe
          }
        }
        // Guest open timed out — keep host buffer visible; do not resurrect Opening toast.
        lastOpenedRef.current = null
        setContentReady(false)
        setStatus('')
        return null
      })
      .catch(() => {
        lastOpenedRef.current = null
        setContentReady(false)
        setStatus('')
      })
      .finally(() => {
        openingRef.current = false
      })
  }

  const startEngine = async (path: string): Promise<void> => {
    const startId = ++startIdRef.current
    readyRef.current = false
    lastOpenedRef.current = null
    setContentReady(false)
    setError(null)
    setStatus('Starting VOXDEV editor engine…')
    setUrl(null)

    const api = window.electronAPI
    if (!api?.workbenchStart) {
      const message = 'Editor engine needs the Electron app.'
      setError(message)
      setStatus('')
      onFailedRef.current?.(message)
      return
    }

    try {
      const result = await api.workbenchStart({
        folderPath: path,
        // Prefer opening the active Explorer file on first boot so the center is never empty.
        openFilePath: openFilePathRef.current || null
      })
      if (startId !== startIdRef.current) return
      if ('error' in result) {
        setError(result.error)
        setStatus('')
        onFailedRef.current?.(result.error)
        return
      }
      setUrl(result.url)
      setStatus('Loading editor…')
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      setError(message)
      setStatus('')
      onFailedRef.current?.(message)
    }
  }

  useEffect(() => {
    if (!folderPath || !visible) return
    void startEngine(folderPath)
    const timeout = window.setTimeout(() => {
      if (!readyRef.current) {
        const message = 'Editor engine timed out. Click Retry.'
        setError(message)
        setStatus('')
        onFailedRef.current?.(message)
      }
    }, 45000)
    return () => {
      startIdRef.current += 1
      window.clearTimeout(timeout)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [folderPath, visible])

  // Create the guest webview once per engine URL — never tear it down on Explorer clicks.
  useEffect(() => {
    if (!url || !hostRef.current) return
    const host = hostRef.current
    host.innerHTML = ''

    const webview = document.createElement('webview') as unknown as WebviewElement
    webview.setAttribute('class', 'iwp-workbench-frame')
    webview.setAttribute('allowpopups', 'true')
    webview.setAttribute('webpreferences', 'contextIsolation=yes, javascript=yes')
    webview.style.width = '100%'
    webview.style.height = '100%'
    webview.style.display = 'flex'
    // Hide native guest until contentReady — otherwise it covers HostMonacoFallback with black.
    if (!contentReady || !openFilePathRef.current) {
      webview.style.setProperty('visibility', 'hidden', 'important')
      webview.style.setProperty('opacity', '0', 'important')
      webview.style.setProperty('pointer-events', 'none', 'important')
      host.style.setProperty('visibility', 'hidden', 'important')
      host.style.setProperty('opacity', '0', 'important')
      host.style.setProperty('pointer-events', 'none', 'important')
    }
    webview.src = url
    webviewRef.current = webview
    host.appendChild(webview as unknown as Node)

    const polish = async (): Promise<void> => {
      // Electron often boots the guest at zoomFactor 0.25. Lock 1:1 and reload once.
      let priorZoom = 1
      try {
        priorZoom = webview.getZoomFactor?.() ?? 1
        webview.setZoomFactor?.(1)
        webview.setZoomLevel?.(0)
      } catch {
        /* ignore */
      }
      if (Math.abs(priorZoom - 1) > 0.05 && webview.dataset.voxZoomReloaded !== '1') {
        webview.dataset.voxZoomReloaded = '1'
        lastOpenedRef.current = null
        readyRef.current = false
        setContentReady(false)
        try {
          webview.setZoomFactor?.(1)
          webview.setZoomLevel?.(0)
        } catch {
          /* ignore */
        }
        const current = webview.src
        if (current) {
          webview.src = current
          return
        }
      }
      try {
        const css = (await window.electronAPI?.workbenchDebrandCss?.()) || ''
        if (css) await webview.insertCSS(css)
      } catch {
        /* ignore */
      }
      try {
        await webview.executeJavaScript(CHROME_BOOT_JS, true)
      } catch {
        /* ignore */
      }

      // Wait briefly for workbench shell before first open (avoids blank first paint).
      for (let i = 0; i < 40; i++) {
        try {
          const probe = (await webview.executeJavaScript(
            `window.__voxdevContentProbe ? window.__voxdevContentProbe() : { hasWorkbench: !!document.querySelector('.monaco-workbench') }`,
            true
          )) as { hasWorkbench?: boolean }
          if (probe?.hasWorkbench) break
        } catch {
          /* ignore */
        }
        await new Promise((r) => window.setTimeout(r, 100))
      }

      readyRef.current = true
      setError(null)
      onReadyRef.current?.()
      const pendingOpen = openFilePathRef.current
      const pendingKey = pendingOpen ? `${openSeqRef.current}:${pendingOpen}` : null
      if (pendingOpen && pendingKey) {
        enqueueOpen(webview, pendingOpen, pendingKey)
      } else {
        // Untitled buffers have no disk path. An empty guest paints a blank
        // black center after chrome is stripped, so keep the host editor up.
        setStatus('')
        setContentReady(false)
      }
      window.setTimeout(() => {
        try {
          webview.setZoomFactor?.(1)
          webview.setZoomLevel?.(0)
        } catch {
          /* ignore */
        }
      }, 400)
    }

    const onDomReady = (): void => {
      void polish()
    }
    const onStartLoading = (): void => {
      try {
        webview.setZoomFactor?.(1)
        webview.setZoomLevel?.(0)
      } catch {
        /* ignore */
      }
    }
    const onFail = (): void => {
      const message = 'Editor engine failed to load.'
      setError(message)
      setStatus('')
      onFailedRef.current?.(message)
    }

    webview.addEventListener('did-start-loading', onStartLoading)
    webview.addEventListener('dom-ready', onDomReady)
    webview.addEventListener('did-fail-load', onFail)

    return () => {
      webview.removeEventListener('did-start-loading', onStartLoading)
      webview.removeEventListener('dom-ready', onDomReady)
      webview.removeEventListener('did-fail-load', onFail)
      webviewRef.current = null
      host.innerHTML = ''
    }
  }, [url])

  // VOXDEV Explorer → open file in warm engine (openSeq forces same-path reopen).
  useEffect(() => {
    if (!openFilePath) return
    const key = `${openSeq}:${openFilePath}`
    if (lastOpenedRef.current === key && contentReady) return
    const webview = webviewRef.current
    if (!webview || !readyRef.current) return
    if (typeof webview.executeJavaScript !== 'function') return
    enqueueOpen(webview, openFilePath, key)
  }, [openFilePath, openSeq, contentReady])

  // If open stayed blank, retry a few times after the in-flight open finishes.
  useEffect(() => {
    if (!openFilePath || contentReady || error) return
    if (!readyRef.current) return
    let tries = 0
    let cancelled = false
    const tick = (): void => {
      if (cancelled) return
      if (contentReady || openingRef.current) return
      tries += 1
      const webview = webviewRef.current
      if (!webview || !openFilePathRef.current) return
      const key = `${openSeqRef.current}:${openFilePathRef.current}`
      if (lastOpenedRef.current === key) return
      enqueueOpen(webview, openFilePathRef.current, key)
      if (tries < 6) window.setTimeout(tick, 900)
    }
    const start = window.setTimeout(tick, 1200)
    return () => {
      cancelled = true
      window.clearTimeout(start)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openFilePath, openSeq, contentReady, error, url])

  if (!visible) return null

  // Full-screen block only while the engine URL is missing or failed.
  // No "Opening file…" banner — HostMonacoFallback already shows the buffer.
  const blockCenter = !!error || (!url && !!status)

  return (
    <div className="iwp-workbench-embed" data-content-ready={guestVisible ? '1' : '0'}>
      {blockCenter && (
        <div className={`iwp-workbench-status ${error ? 'is-error' : ''}`}>
          {error ? (
            <>
              <div className="iwp-workbench-status__error">{error}</div>
              <button
                type="button"
                className="iwp-upgrade-btn"
                onClick={() => {
                  void startEngine(folderPath)
                }}
              >
                Retry editor engine
              </button>
            </>
          ) : (
            status || 'Starting VOXDEV editor engine…'
          )}
        </div>
      )}
      <div ref={hostRef} className="iwp-workbench-webview-host" style={{ position: 'absolute', inset: 0 }} />
    </div>
  )
}

export default WorkbenchEmbed
