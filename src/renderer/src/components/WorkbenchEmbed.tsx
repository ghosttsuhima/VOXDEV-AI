import React, { useEffect, useRef, useState } from 'react'

interface WorkbenchEmbedProps {
  folderPath: string
  visible: boolean
}

/**
 * Hosts the debranded portable workbench engine inside VOXDEV chrome.
 * Uses a full-bleed iframe (reliable sizing). Stock chrome is hidden via
 * seeded settings + light CSS injection is best-effort only.
 */
export const WorkbenchEmbed: React.FC<WorkbenchEmbedProps> = ({ folderPath, visible }) => {
  const [status, setStatus] = useState('Starting VOXDEV editor engine…')
  const [error, setError] = useState<string | null>(null)
  const [url, setUrl] = useState<string | null>(null)
  const iframeRef = useRef<HTMLIFrameElement | null>(null)
  const startIdRef = useRef(0)

  const startEngine = async (path: string): Promise<void> => {
    const startId = ++startIdRef.current
    setError(null)
    setStatus('Starting VOXDEV editor engine…')
    setUrl(null)

    const api = window.electronAPI
    if (!api?.workbenchStart) {
      setError('Editor engine needs the Electron app.')
      return
    }

    const result = await api.workbenchStart({ folderPath: path })
    if (startId !== startIdRef.current) return
    if ('error' in result) {
      setError(result.error)
      setStatus('')
      return
    }
    setUrl(result.url)
    setStatus('Loading editor…')
  }

  useEffect(() => {
    if (!folderPath) return
    void startEngine(folderPath)
    return () => {
      startIdRef.current += 1
    }
  }, [folderPath])

  useEffect(() => {
    if (!url || !iframeRef.current) return
    const iframe = iframeRef.current
    const onLoad = (): void => {
      setStatus('')
      // Best-effort scrub if same-origin policies allow (often blocked; settings cover chrome).
      try {
        const doc = iframe.contentDocument
        if (!doc) return
        const style = doc.createElement('style')
        style.textContent = `
          .gettingStartedContainer, .welcomePage { display: none !important; }
        `
        doc.head?.appendChild(style)
      } catch {
        /* cross-origin — expected */
      }
    }
    iframe.addEventListener('load', onLoad)
    return () => iframe.removeEventListener('load', onLoad)
  }, [url])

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
      {url && (
        <iframe
          ref={iframeRef}
          className="iwp-workbench-frame"
          title="VOXDEV Editor"
          src={url}
          allow="clipboard-read; clipboard-write; fullscreen"
        />
      )}
    </div>
  )
}

export default WorkbenchEmbed
