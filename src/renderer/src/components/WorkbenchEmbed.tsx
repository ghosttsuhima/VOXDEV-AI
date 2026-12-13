import React, { useEffect, useRef, useState } from 'react'

interface WorkbenchEmbedProps {
  folderPath: string
  visible: boolean
  /** Absolute path of a file the VOXDEV Explorer wants opened in the engine editor. */
  openFilePath?: string | null
  onReady?: () => void
  onFailed?: (message: string) => void
}

type WebviewElement = HTMLElement & {
  src: string
  executeJavaScript: (code: string, userGesture?: boolean) => Promise<unknown>
  insertCSS: (css: string) => Promise<string>
  addEventListener: HTMLElement['addEventListener']
  removeEventListener: HTMLElement['removeEventListener']
}

/** Reveal hidden engine explorer just long enough to activate a file, then hide again. */
function openFileScript(filePath: string): string {
  const full = JSON.stringify(filePath.replace(/\\/g, '/'))
  const base = JSON.stringify(filePath.replace(/\\/g, '/').split('/').pop() || filePath)
  return `
(async () => {
  const full = ${full};
  const base = ${base};
  const sidebar = document.querySelector('.part.sidebar');
  if (sidebar) {
    sidebar.style.setProperty('display', 'block', 'important');
    sidebar.style.setProperty('width', '1px', 'important');
    sidebar.style.setProperty('opacity', '0', 'important');
    sidebar.style.setProperty('visibility', 'visible', 'important');
    sidebar.style.setProperty('pointer-events', 'auto', 'important');
    sidebar.style.setProperty('overflow', 'hidden', 'important');
  }
  await new Promise((r) => setTimeout(r, 150));
  const rows = Array.from(document.querySelectorAll('.monaco-list-row'));
  const match = rows.find((r) => {
    const label = (r.getAttribute('aria-label') || r.textContent || '').replace(/\\\\/g, '/');
    return label === base || label.endsWith('/' + base) || label.includes(full) || label.endsWith(base);
  });
  if (match) {
    match.click();
    match.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, view: window }));
  }
  await new Promise((r) => setTimeout(r, 400));
  if (sidebar) {
    sidebar.style.setProperty('display', 'none', 'important');
    sidebar.style.setProperty('width', '0', 'important');
    sidebar.style.setProperty('opacity', '0', 'important');
  }
  return {
    ok: !!match,
    tabs: Array.from(document.querySelectorAll('.tabs-container .tab')).map((t) => (t.textContent || '').trim()),
    hasEditor: !!document.querySelector('.monaco-editor')
  };
})();
`
}

const CHROME_BOOT_JS = `
(() => {
  if (window.__voxdevChromeBoot) return;
  window.__voxdevChromeBoot = true;
  const hide = () => {
    document.querySelectorAll(
      '.part.activitybar, .part.sidebar, .part.titlebar, .part.statusbar, .part.auxiliarybar, .part.panel, .editor-group-watermark, .chat-welcome-view, .interactive-session'
    ).forEach((el) => { try { el.style.setProperty('display', 'none', 'important'); } catch (_) {} });
  };
  hide();
  setTimeout(hide, 500);
  setTimeout(hide, 1500);
  setTimeout(hide, 4000);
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
  onReady,
  onFailed
}) => {
  const [status, setStatus] = useState('Starting VOXDEV editor engine…')
  const [error, setError] = useState<string | null>(null)
  const [url, setUrl] = useState<string | null>(null)
  const hostRef = useRef<HTMLDivElement | null>(null)
  const webviewRef = useRef<WebviewElement | null>(null)
  const startIdRef = useRef(0)
  const readyRef = useRef(false)
  const lastOpenedRef = useRef<string | null>(null)

  const startEngine = async (path: string): Promise<void> => {
    const startId = ++startIdRef.current
    readyRef.current = false
    lastOpenedRef.current = null
    setError(null)
    setStatus('Starting VOXDEV editor engine…')
    setUrl(null)

    const api = window.electronAPI
    if (!api?.workbenchStart) {
      const message = 'Editor engine needs the Electron app.'
      setError(message)
      setStatus('')
      onFailed?.(message)
      return
    }

    try {
      const result = await api.workbenchStart({ folderPath: path })
      if (startId !== startIdRef.current) return
      if ('error' in result) {
        setError(result.error)
        setStatus('')
        onFailed?.(result.error)
        return
      }
      setUrl(result.url)
      setStatus('Loading editor…')
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      setError(message)
      setStatus('')
      onFailed?.(message)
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
        onFailed?.(message)
      }
    }, 45000)
    return () => {
      startIdRef.current += 1
      window.clearTimeout(timeout)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [folderPath, visible])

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
    webview.src = url
    webviewRef.current = webview
    host.appendChild(webview as unknown as Node)

    const polish = async (): Promise<void> => {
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
      readyRef.current = true
      setStatus('')
      setError(null)
      onReady?.()
    }

    const onDomReady = (): void => {
      void polish()
    }
    const onFail = (): void => {
      const message = 'Editor engine failed to load.'
      setError(message)
      setStatus('')
      onFailed?.(message)
    }

    webview.addEventListener('dom-ready', onDomReady)
    webview.addEventListener('did-fail-load', onFail)

    return () => {
      webview.removeEventListener('dom-ready', onDomReady)
      webview.removeEventListener('did-fail-load', onFail)
      webviewRef.current = null
      host.innerHTML = ''
    }
  }, [url, onReady, onFailed])

  // VOXDEV Explorer → open file in engine editor center.
  useEffect(() => {
    if (!openFilePath) return
    if (lastOpenedRef.current === openFilePath) return
    const webview = webviewRef.current
    if (!webview || !readyRef.current) return
    lastOpenedRef.current = openFilePath
    void webview.executeJavaScript(openFileScript(openFilePath), true).catch(() => undefined)
  }, [openFilePath, url, status])

  if (!visible) return null

  return (
    <div className="iwp-workbench-embed">
      {(status || error) && (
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
            status
          )}
        </div>
      )}
      <div ref={hostRef} className="iwp-workbench-webview-host" style={{ position: 'absolute', inset: 0 }} />
    </div>
  )
}

export default WorkbenchEmbed
