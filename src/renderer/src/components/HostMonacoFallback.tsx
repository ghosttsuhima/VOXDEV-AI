import React, { useEffect, useRef } from 'react'
import Editor, { type OnMount } from '@monaco-editor/react'

interface HostMonacoFallbackProps {
  value: string
  language: string
  path?: string | null
  visible: boolean
  onChange?: (value: string) => void
}

/**
 * Instant host-side editor so the center is never blank while the Full engine
 * boots / opens a file. Hidden once the workbench reports content-ready.
 */
export const HostMonacoFallback: React.FC<HostMonacoFallbackProps> = ({
  value,
  language,
  path,
  visible,
  onChange
}) => {
  const editorRef = useRef<Parameters<OnMount>[0] | null>(null)

  useEffect(() => {
    if (!visible) return
    const ed = editorRef.current
    if (!ed) return
    const id = window.requestAnimationFrame(() => {
      try {
        ed.layout()
      } catch {
        /* ignore */
      }
    })
    return () => window.cancelAnimationFrame(id)
  }, [visible, value, language])

  if (!visible) return null

  return (
    <div className="iwp-monaco-host iwp-monaco-fallback" data-path={path || ''}>
      {/* Plain text paints in the same frame — Monaco replaces it once mounted. */}
      <pre className="iwp-monaco-preload" aria-hidden>
        {value || ' '}
      </pre>
      <Editor
        height="100%"
        width="100%"
        theme="vs-dark"
        language={language || 'plaintext'}
        value={value}
        path={path || undefined}
        loading={null}
        onMount={(editor) => {
          editorRef.current = editor
          try {
            editor.layout()
          } catch {
            /* ignore */
          }
        }}
        onChange={(next) => {
          if (typeof next === 'string') onChange?.(next)
        }}
        options={{
          minimap: { enabled: false },
          fontSize: 13,
          fontFamily: 'Consolas, "Courier New", monospace',
          scrollBeyondLastLine: false,
          wordWrap: 'off',
          automaticLayout: true,
          renderLineHighlight: 'line',
          padding: { top: 8 }
        }}
      />
    </div>
  )
}

export default HostMonacoFallback
