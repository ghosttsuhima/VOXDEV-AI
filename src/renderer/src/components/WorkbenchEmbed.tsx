import React, { useEffect, useRef, useState } from 'react'

interface WorkbenchEmbedProps {
  folderPath: string
  visible: boolean
}

type WebviewElement = HTMLElement & {
  src: string
  insertCSS: (css: string) => Promise<string>
  executeJavaScript: (code: string, userGesture?: boolean) => Promise<unknown>
  addEventListener: (
    type: string,
    listener: (event: Event) => void,
    options?: boolean | AddEventListenerOptions
  ) => void
  removeEventListener: (type: string, listener: (event: Event) => void) => void
}

/**
 * Hosts the debranded portable workbench engine inside VOXDEV chrome.
 * Uses Electron <webview> so we can insertCSS (cross-origin iframe cannot).
 */
export const WorkbenchEmbed: React.FC<WorkbenchEmbedProps> = ({ folderPath, visible }) => {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const webviewRef = useRef<WebviewElement | null>(null)
  const [status, setStatus] = useState('Starting VOXDEV editor engine…')
  const [error, setError] = useState<string | null>(null)
  const [url, setUrl] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    const start = async (): Promise<void> => {
      setError(null)
      setStatus('Starting VOXDEV editor engine…')
      const api = window.electronAPI
      if (!api?.workbenchStart) {
        setError('Editor engine needs the Electron app.')
        return
      }
      const result = await api.workbenchStart({ folderPath })
      if (cancelled) return
      if ('error' in result) {
        setError(result.error)
        return
      }
      setUrl(result.url)
      setStatus('Loading editor…')
    }
    void start()
    return () => {
      cancelled = true
    }
  }, [folderPath])

  useEffect(() => {
    if (!url || !hostRef.current) return

    const host = hostRef.current
    host.innerHTML = ''
    const webview = document.createElement('webview') as unknown as WebviewElement
    webview.setAttribute('allowpopups', 'false')
    webview.setAttribute('webpreferences', 'contextIsolation=yes, nodeIntegration=no')
    webview.style.width = '100%'
    webview.style.height = '100%'
    webview.style.border = '0'
    webview.style.display = visible ? 'flex' : 'none'
    webview.src = url
    host.appendChild(webview)
    webviewRef.current = webview

    const applyBrand = async (): Promise<void> => {
      try {
        const css =
          (await window.electronAPI?.workbenchDebrandCss?.()) ??
          `
            .gettingStartedContainer, .welcomePage { display: none !important; }
            .monaco-workbench .part.activitybar,
            .monaco-workbench .part.sidebar,
            .monaco-workbench .part.auxiliarybar,
            .monaco-workbench .part.titlebar,
            .monaco-workbench .part.statusbar,
            .monaco-workbench .part.panel { display: none !important; }
          `
        await webview.insertCSS(css)
        await webview.insertCSS(`
          .monaco-workbench .part.activitybar,
          .monaco-workbench .part.sidebar,
          .monaco-workbench .part.auxiliarybar,
          .monaco-workbench .part.titlebar,
          .monaco-workbench .part.statusbar {
            display: none !important;
            width: 0 !important;
            min-width: 0 !important;
          }
          .monaco-workbench .part.panel {
            display: none !important;
          }
        `)
        await webview.executeJavaScript(`
          (() => {
            document.title = 'VOXDEV AI';
            const scrub = () => {
              document.querySelectorAll('a, button, h1, h2, h3, span, div').forEach((el) => {
                const text = (el.textContent || '').trim();
                if (/deploy code-server/i.test(text) || /visual studio code/i.test(text) || /get started with vs/i.test(text) || (/code-server/i.test(text) && text.length < 48)) {
                  const node = el.closest('.gettingStartedCategory, .gettingStartedCategoryContainer, section, article, .monaco-button, .gettingStarted') || el;
                  if (node instanceof HTMLElement) node.style.display = 'none';
                }
              });
            };
            scrub();
            setInterval(scrub, 2000);
          })();
        `)
        setStatus('')
      } catch (err) {
        setStatus('')
        console.warn('VOXDEV debrand inject failed', err)
      }
    }

    const onDom = (): void => {
      void applyBrand()
    }
    webview.addEventListener('dom-ready', onDom)
    webview.addEventListener('did-finish-load', onDom)

    return () => {
      webview.removeEventListener('dom-ready', onDom)
      webview.removeEventListener('did-finish-load', onDom)
      webviewRef.current = null
      host.innerHTML = ''
    }
  }, [url, visible])

  useEffect(() => {
    const webview = webviewRef.current
    if (!webview) return
    webview.style.display = visible ? 'flex' : 'none'
  }, [visible])

  return (
    <div className="iwp-workbench-embed" hidden={!visible}>
      {(status || error) && (
        <div className="iwp-workbench-status">
          {error ? (
            <>
              <div className="iwp-workbench-status__error">{error}</div>
              <button
                type="button"
                className="iwp-upgrade-btn"
                onClick={() => {
                  setUrl(null)
                  setError(null)
                  setStatus('Retrying…')
                  void window.electronAPI?.workbenchStart?.({ folderPath }).then((result) => {
                    if ('error' in result) setError(result.error)
                    else setUrl(result.url)
                  })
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
      <div ref={hostRef} className="iwp-workbench-host" />
    </div>
  )
}

export default WorkbenchEmbed
