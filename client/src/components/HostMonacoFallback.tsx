import React, { useEffect, useRef } from 'react'
import type { editor as MonacoEditor } from 'monaco-editor'
import Editor, { type OnMount } from '@monaco-editor/react'
import { getSettings } from '../lib/appearance'

/** Kept stable: a new object on each render would reset the user's editor settings. */
const BASE_OPTIONS: MonacoEditor.IStandaloneEditorConstructionOptions = {
  scrollBeyondLastLine: false,
  automaticLayout: true,
  renderLineHighlight: 'line',
  padding: { top: 8 }
}

let mountedEditor: Parameters<OnMount>[0] | null = null

/** Formats the open buffer and returns its text, or null when no host editor is showing. */
export async function formatHostEditor(): Promise<string | null> {
  const editor = mountedEditor
  if (!editor) return null
  try {
    await editor.getAction('editor.action.formatDocument')?.run()
  } catch {
    /* no formatter for this language */
  }
  return mountedEditor === editor ? editor.getValue() : null
}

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
    const prefs = getSettings()
    ed.updateOptions({
      fontSize,
      fontFamily,
      wordWrap: prefs.editorWordWrap ? 'on' : 'off',
      minimap: { enabled: prefs.editorMinimap },
      lineNumbers: prefs.editorLineNumbers,
      cursorStyle: prefs.editorCursorStyle,
      renderWhitespace: prefs.editorRenderWhitespace,
      stickyScroll: { enabled: prefs.editorStickyScroll }
    })
    ed.getModel()?.updateOptions({ tabSize: prefs.editorTabSize })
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
          mountedEditor = editor
          editor.onDidDispose(() => {
            if (mountedEditor === editor) mountedEditor = null
          })
          try {
            editor.layout()
            applyEditorAppearance()
            editor.onDidChangeModel((event) => {
              if (event.newModelUrl) applyEditorAppearance()
            })
          } catch {
            /* ignore */
          }
        }}
        onChange={(next) => {
          if (typeof next === 'string') onChange?.(next)
        }}
        options={BASE_OPTIONS}
      />
    </div>
  )
}

export default HostMonacoFallback
