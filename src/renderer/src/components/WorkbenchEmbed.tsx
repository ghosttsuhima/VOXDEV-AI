import React, { useEffect, useRef, useState } from 'react'

interface WorkbenchEmbedProps {
  folderPath: string
  visible: boolean
  onReady?: () => void
  onFailed?: (message: string) => void
}

/**
 * Portable full editor engine (iframe). Preferred default when Electron can host it;
 * parent keeps Monaco mounted as fallback if this fails or is still booting.
 */
export const WorkbenchEmbed: React.FC<WorkbenchEmbedProps> = ({
  folderPath,
  visible,
  onReady,
  onFailed
}) => {
  const [status, setStatus] = useState('Starting VOXDEV editor engine…')
  const [error, setError] = useState<string | null>(null)
  const [url, setUrl] = useState<string | null>(null)
  const iframeRef = useRef<HTMLIFrameElement | null>(null)
  const startIdRef = useRef(0)
  const readyRef = useRef(false)

  const startEngine = async (path: string): Promise<void> => {
    const startId = ++startIdRef.current
    readyRef.current = false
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
        const message = 'Editor engine timed out — use Monaco editor.'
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
    if (!url || !iframeRef.current) return
    const iframe = iframeRef.current
    const onLoad = (): void => {
      readyRef.current = true
      setStatus('')
      onReady?.()
    }
    iframe.addEventListener('load', onLoad)
    return () => iframe.removeEventListener('load', onLoad)
  }, [url, onReady])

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
          title="VOXDEV Editor Engine"
          src={url}
          allow="clipboard-read; clipboard-write; fullscreen"
        />
      )}
    </div>
  )
}

export default WorkbenchEmbed
