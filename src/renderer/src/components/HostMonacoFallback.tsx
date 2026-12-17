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
  const monacoRef = useRef<Parameters<OnMount>[1] | null>(null)

  const applyEditorAppearance = (): void => {
    const ed = editorRef.current
    const monaco = monacoRef.current
    if (!ed || !monaco) return
    const cs = getComputedStyle(document.documentElement)
    const light = (document.documentElement.dataset.theme || '').includes('light')
    const fontSize = Number.parseInt(cs.getPropertyValue('--vox-code-font-size'), 10) || 12
    const fontFamily = cs.getPropertyValue('--vox-font-code').trim() || 'Consolas, monospace'
    const background = cs.getPropertyValue('--vox-editor').trim() || (light ? '#ffffff' : '#1e1e1e')
    const foreground = cs.getPropertyValue('--vox-text').trim() || (light ? '#1c1c1c' : '#e8e8e8')
    const accent = cs.getPropertyValue('--vox-accent').trim() || '#2ec8f0'
    const muted = cs.getPropertyValue('--vox-text-muted').trim() || '#8d8d8d'
    ed.updateOptions({
      fontSize,
      fontFamily,
      wordWrap: document.documentElement.dataset.wrapCode === 'on' ? 'on' : 'off'
    })
    monaco.editor.defineTheme('voxdev', {
      base: light ? 'vs' : 'vs-dark',
      inherit: true,
      rules: [],
      colors: {
        'editor.background': background,
        'editor.foreground': foreground,
        'editorCursor.foreground': accent,
        'editorLineNumber.foreground': muted,
        'editorLineNumber.activeForeground': foreground
      }
    })
    monaco.editor.setTheme('voxdev')
  }

  useEffect(() => {
    applyEditorAppearance()
    window.addEventListener('vox-appearance', applyEditorAppearance)
    return () => window.removeEventListener('vox-appearance', applyEditorAppearance)
  }, [])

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
        onMount={(editor, monaco) => {
          editorRef.current = editor
          monacoRef.current = monaco
          try {
            editor.layout()
            applyEditorAppearance()
          } catch {
            /* ignore */
          }
        }}
        onChange={(next) => {
          if (typeof next === 'string') onChange?.(next)
        }}
        options={{
          minimap: { enabled: false },
          fontSize: 12,
          fontFamily: 'ui-monospace, Consolas, monospace',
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
