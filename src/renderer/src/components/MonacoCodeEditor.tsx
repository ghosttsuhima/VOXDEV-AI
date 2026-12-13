import React, { useEffect, useRef } from 'react'
import Editor, { loader, type OnMount } from '@monaco-editor/react'
import * as monaco from 'monaco-editor'

loader.config({ monaco })

interface MonacoCodeEditorProps {
  path?: string
  value: string
  language: string
  wordWrap: boolean
  fontSize: number
  onChange: (value: string) => void
  onCursorChange: (line: number, column: number) => void
}

export const MonacoCodeEditor: React.FC<MonacoCodeEditorProps> = ({
  path,
  value,
  language,
  wordWrap,
  fontSize,
  onChange,
  onCursorChange
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null)

  const layoutEditor = (): void => {
    const editor = editorRef.current
    const host = hostRef.current
    if (!editor || !host) return
    const { width, height } = host.getBoundingClientRect()
    if (width > 0 && height > 0) {
      editor.layout({ width: Math.floor(width), height: Math.floor(height) })
    }
  }

  useEffect(() => {
    const editor = editorRef.current
    if (!editor) return
    editor.updateOptions({
      wordWrap: wordWrap ? 'on' : 'off',
      fontSize
    })
  }, [wordWrap, fontSize])

  // Monaco often mounts at 0×0 inside flex layouts; re-layout whenever the host size changes
  // or when this pane becomes visible again (e.g. after leaving Full editor engine).
  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    layoutEditor()
    const ro = new ResizeObserver(() => {
      layoutEditor()
    })
    ro.observe(host)
    const onWinResize = (): void => layoutEditor()
    window.addEventListener('resize', onWinResize)
    const timer = window.setTimeout(layoutEditor, 50)
    const timer2 = window.setTimeout(layoutEditor, 250)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', onWinResize)
      window.clearTimeout(timer)
      window.clearTimeout(timer2)
    }
  }, [path, value])

  const handleMount: OnMount = (editor) => {
    editorRef.current = editor
    editor.onDidChangeCursorPosition((event) => {
      onCursorChange(event.position.lineNumber, event.position.column)
    })
    layoutEditor()
    window.requestAnimationFrame(layoutEditor)
    editor.focus()
  }

  return (
    <div ref={hostRef} className="iwp-monaco-host">
      <Editor
        height="100%"
        width="100%"
        path={path}
        theme="vs-dark"
        language={language}
        value={value}
        onChange={(next) => onChange(next ?? '')}
        onMount={handleMount}
        options={{
          automaticLayout: true,
          minimap: { enabled: false },
          scrollBeyondLastLine: false,
          fontFamily: 'Consolas, "Courier New", monospace',
          fontSize,
          wordWrap: wordWrap ? 'on' : 'off',
          renderLineHighlight: 'line',
          tabSize: 2,
          padding: { top: 8 }
        }}
        loading={<div className="iwp-monaco-loading">Loading editor…</div>}
      />
    </div>
  )
}

export default MonacoCodeEditor
