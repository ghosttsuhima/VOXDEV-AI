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
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null)

  useEffect(() => {
    const editor = editorRef.current
    if (!editor) return
    editor.updateOptions({
      wordWrap: wordWrap ? 'on' : 'off',
      fontSize
    })
  }, [wordWrap, fontSize])

  const handleMount: OnMount = (editor) => {
    editorRef.current = editor
    editor.onDidChangeCursorPosition((event) => {
      onCursorChange(event.position.lineNumber, event.position.column)
    })
    editor.focus()
  }

  return (
    <div className="iwp-monaco-host">
      <Editor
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
