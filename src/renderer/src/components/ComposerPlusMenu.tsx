import React, { useEffect, useMemo, useRef, useState } from 'react'
import './ComposerPlusMenu.css'
import { readAttachmentFile, readAttachmentList } from '../lib/readAttachment'
import { MODE_INSTRUCTION } from '../../../../electron/ai/rules'

export type ComposerMode = 'plan' | 'debug' | 'multitask' | 'ask'

export interface ComposerFile {
  name: string
  text: string
  size: number
  kind: string
}

export interface ComposerMcp {
  id: string
  name: string
  description: string
}

const MODES: { id: ComposerMode; label: string; hint: string; color: string }[] = [
  { id: 'plan', label: 'Plan', hint: 'Generate an implementation plan', color: '#f5a524' },
  { id: 'debug', label: 'Debug', hint: 'Pinpoint the root cause of an issue', color: '#f87171' },
  { id: 'multitask', label: 'Multitask', hint: 'Orchestrate multiple subagents in parallel', color: '#a78bfa' },
  { id: 'ask', label: 'Ask', hint: 'Answer questions without making edits', color: '#4ade80' }
]

const MCPS: ComposerMcp[] = [
  {
    id: 'mcp-github',
    name: 'GitHub MCP Server',
    description: 'Read issues, PRs, branches, and repository metadata'
  },
  {
    id: 'mcp-sqlite',
    name: 'SQLite Local Inspector',
    description: 'Query local SQLite databases and inspect schemas'
  }
]

export const composerModeLabel = (mode: ComposerMode): string =>
  MODES.find((item) => item.id === mode)?.label ?? mode

export function buildComposerQuestion(
  text: string,
  extras: { mode: ComposerMode | null; files: ComposerFile[]; mcps: ComposerMcp[] }
): string {
  const parts: string[] = []
  if (extras.mode) parts.push(MODE_INSTRUCTION[extras.mode])
  for (const mcp of extras.mcps) {
    parts.push(`Use this MCP: ${mcp.name}. ${mcp.description}.`)
  }
  for (const file of extras.files) {
    parts.push(
      `Attached file ${file.name}. The text below was already extracted in VOXDEV. Use it directly and do not ask the user to convert or paste the file:\n${file.text}`
    )
  }
  parts.push(text)
  return parts.join('\n\n')
}

export function formatComposerShown(
  text: string,
  extras: { mode: ComposerMode | null; files: ComposerFile[]; mcps: ComposerMcp[] }
): string {
  const lines = [
    extras.mode ? `[${composerModeLabel(extras.mode)}]` : '',
    text,
    ...extras.files.map((file) => `Attached: ${file.name}`),
    ...extras.mcps.map((mcp) => `MCP: ${mcp.name}`)
  ]
  return lines.filter(Boolean).join('\n')
}

interface ComposerPlusMenuProps {
  open: boolean
  mode: ComposerMode | null
  onClose: () => void
  onSelectMode: (mode: ComposerMode | null) => void
  onAttachFile: (file: ComposerFile) => void
  onAttachFiles?: (files: ComposerFile[]) => void
  onSelectMcp: (mcp: ComposerMcp) => void
  children: React.ReactNode
}

export const ComposerPlusMenu: React.FC<ComposerPlusMenuProps> = ({
  open,
  mode,
  onClose,
  onSelectMode,
  onAttachFile,
  onAttachFiles,
  onSelectMcp,
  children
}) => {
  const rootRef = useRef<HTMLDivElement | null>(null)
  const searchRef = useRef<HTMLInputElement | null>(null)
  const fileRef = useRef<HTMLInputElement | null>(null)
  const folderRef = useRef<HTMLInputElement | null>(null)
  const [query, setQuery] = useState('')
  const [mcpOpen, setMcpOpen] = useState(false)
  const [reading, setReading] = useState(false)

  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    if (!open) return
    setQuery('')
    setMcpOpen(false)
    const focusId = window.setTimeout(() => searchRef.current?.focus(), 0)
    const onPointer = (event: MouseEvent): void => {
      if (rootRef.current?.contains(event.target as Node)) return
      onCloseRef.current()
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onCloseRef.current()
    }
    window.addEventListener('mousedown', onPointer)
    window.addEventListener('keydown', onKey)
    return () => {
      window.clearTimeout(focusId)
      window.removeEventListener('mousedown', onPointer)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  const needle = query.trim().toLowerCase()
  const modes = useMemo(
    () =>
      MODES.filter(
        (item) => !needle || item.label.toLowerCase().includes(needle) || item.hint.toLowerCase().includes(needle)
      ),
    [needle]
  )
  const showAttach =
    !needle ||
    ['attach', 'file', 'folder', 'docx', 'pdf'].some((word) => word.includes(needle))
  const mcpMatches = MCPS.filter(
    (item) =>
      !needle || item.name.toLowerCase().includes(needle) || item.description.toLowerCase().includes(needle)
  )
  const showMcp = !needle || 'mcp'.includes(needle) || mcpMatches.length > 0
  const nothing = modes.length === 0 && !showAttach && !showMcp

  return (
    <div className="cplus-anchor" ref={rootRef}>
      {children}
      {open && (
      <div className="cplus-menu" role="menu" aria-label="Composer actions">
        <div className="cplus-search">
          <input
            ref={searchRef}
            value={query}
            placeholder="Search skills, context, chats..."
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <div className="cplus-list">
          {modes.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              className={mode === item.id ? 'is-on' : ''}
              onClick={() => {
                onSelectMode(mode === item.id ? null : item.id)
                onClose()
              }}
            >
              <ModeIcon id={item.id} color={item.color} />
              <span className="cplus-label">{item.label}</span>
              <span className="cplus-hint">{item.hint}</span>
            </button>
          ))}
          {modes.length > 0 && (showAttach || showMcp) && <div className="cplus-divider" />}
          {showAttach && (
            <button type="button" role="menuitem" disabled={reading} onClick={() => fileRef.current?.click()}>
              <PaperclipIcon />
              <span className="cplus-label">{reading ? 'Reading…' : 'Attach'}</span>
              <span className="cplus-hint">File, including docx and pdf</span>
            </button>
          )}
          {showAttach && (
            <button type="button" role="menuitem" disabled={reading} onClick={() => folderRef.current?.click()}>
              <PaperclipIcon />
              <span className="cplus-label">Folder</span>
              <span className="cplus-hint">Read the text inside a folder</span>
            </button>
          )}
          {showMcp && (
            <div className="cplus-mcp">
              <button
                type="button"
                role="menuitem"
                aria-expanded={mcpOpen || needle.length > 0}
                onClick={() => setMcpOpen((current) => !current)}
              >
                <PlugIcon />
                <span className="cplus-label">MCP</span>
                <span className="cplus-chevron" aria-hidden="true">
                  ›
                </span>
              </button>
              {(mcpOpen || needle.length > 0) && (
                <div className="cplus-submenu" role="menu" aria-label="MCP">
                  {(needle ? mcpMatches : MCPS).map((mcp) => (
                    <button
                      key={mcp.id}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        onSelectMcp(mcp)
                        onClose()
                      }}
                    >
                      <span className="cplus-label">{mcp.name}</span>
                      <span className="cplus-hint">{mcp.description}</span>
                    </button>
                  ))}
                  {needle && mcpMatches.length === 0 && (
                    <div className="cplus-empty">No MCP matches</div>
                  )}
                </div>
              )}
            </div>
          )}
          {nothing && <div className="cplus-empty">No matches</div>}
        </div>
        <input
          ref={fileRef}
          className="cplus-file"
          type="file"
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (!file) return
            setReading(true)
            void readAttachmentFile(file)
              .then((item) => {
                onAttachFile(item)
                onClose()
              })
              .finally(() => setReading(false))
          }}
        />
        <input
          ref={folderRef}
          className="cplus-file"
          type="file"
          multiple
          {...{ webkitdirectory: '', directory: '' }}
          onChange={(event) => {
            const picked = [...(event.target.files ?? [])]
            event.target.value = ''
            if (!picked.length) return
            setReading(true)
            void readAttachmentList(picked)
              .then((items) => {
                if (onAttachFiles) onAttachFiles(items)
                else items.forEach((item) => onAttachFile(item))
                onClose()
              })
              .finally(() => setReading(false))
          }}
        />
      </div>
      )}
    </div>
  )
}

const formatFileSize = (size: number): string => {
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${Math.max(1, Math.round(size / 1024))} KB`
  const mb = size / (1024 * 1024)
  return `${mb >= 10 ? Math.round(mb) : mb.toFixed(1)} MB`
}

const displayFileName = (name: string): string => {
  const dot = name.lastIndexOf('.')
  const stem = dot > 0 ? name.slice(0, dot) : name
  const max = 22
  if (stem.length <= max) return stem
  const tail = 3
  return `${stem.slice(0, max - tail - 1)}…${stem.slice(-tail)}`
}

export const ComposerFileCards: React.FC<{
  files: ComposerFile[]
  onRemove: (name: string) => void
}> = ({ files, onRemove }) => {
  if (files.length === 0) return null
  return (
    <div className="cplus-filecards">
      {files.map((file) => (
        <div key={file.name} className="cplus-filecard">
          <div className="cplus-filecard__icon" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <path
                d="M3.2 1.6h6.1L12.8 5v9.4H3.2V1.6Z"
                stroke="currentColor"
                strokeWidth="1.1"
                strokeLinejoin="round"
              />
              <path d="M9.1 1.6V5.1h3.7" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" />
              <path d="M5 7.2h6M5 9.1h6M5 11h4" stroke="currentColor" strokeWidth="1" strokeLinecap="round" />
            </svg>
            <span>{file.kind.slice(0, 4)}</span>
          </div>
          <div className="cplus-filecard__meta">
            <span className="cplus-filecard__name" title={file.name}>
              {displayFileName(file.name)}
            </span>
            <span className="cplus-filecard__size">{formatFileSize(file.size)}</span>
          </div>
          <button type="button" className="cplus-filecard__remove" aria-label={`Remove ${file.name}`} onClick={() => onRemove(file.name)}>
            ×
          </button>
        </div>
      ))}
    </div>
  )
}

export const ComposerContextChips: React.FC<{
  mode: ComposerMode | null
  mcps: ComposerMcp[]
  onClearMode: () => void
  onRemoveMcp: (id: string) => void
}> = ({ mode, mcps, onClearMode, onRemoveMcp }) => {
  if (!mode && mcps.length === 0) return null
  return (
    <div className="cplus-chips">
      {mode && (
        <button type="button" className="cplus-chip" onClick={onClearMode}>
          {composerModeLabel(mode)} <span aria-hidden="true">×</span>
        </button>
      )}
      {mcps.map((mcp) => (
        <button key={mcp.id} type="button" className="cplus-chip" onClick={() => onRemoveMcp(mcp.id)}>
          {mcp.name} <span aria-hidden="true">×</span>
        </button>
      ))}
    </div>
  )
}

const ModeIcon: React.FC<{ id: ComposerMode; color: string }> = ({ id, color }) => {
  if (id === 'plan') {
    return (
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path d="M3 4.5h10M3 8h10M3 11.5h6" stroke={color} strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    )
  }
  if (id === 'debug') {
    return (
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path d="M6 3.2 8 5.2 10 3.2M5 7.2h6M4.2 5.6 6 7.2M11.8 5.6 10 7.2M5 12.6c.6 1 1.6 1.6 3 1.6s2.4-.6 3-1.6" stroke={color} strokeWidth="1.3" strokeLinecap="round" />
        <circle cx="8" cy="9.2" r="2.6" stroke={color} strokeWidth="1.3" />
      </svg>
    )
  }
  if (id === 'multitask') {
    return (
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <circle cx="4.2" cy="8" r="1.7" stroke={color} strokeWidth="1.3" />
        <circle cx="11.8" cy="4.4" r="1.7" stroke={color} strokeWidth="1.3" />
        <circle cx="11.8" cy="11.6" r="1.7" stroke={color} strokeWidth="1.3" />
      </svg>
    )
  }
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="5.2" stroke={color} strokeWidth="1.3" />
      <path d="M6.4 6.5a1.6 1.6 0 1 1 2.2 1.5c-.5.2-.8.6-.8 1.1V9.4" stroke={color} strokeWidth="1.3" strokeLinecap="round" />
      <circle cx="7.8" cy="11.2" r="0.6" fill={color} />
    </svg>
  )
}

const PaperclipIcon: React.FC = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path
      d="M6.2 8.6 9.4 5.4a2 2 0 0 1 2.8 2.8L8 12.4a3.1 3.1 0 0 1-4.4-4.4L8 3.6"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
    />
  </svg>
)

const PlugIcon: React.FC = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path
      d="M6 2.8v3.2M10 2.8v3.2M4.6 6h6.8v1.4a3.4 3.4 0 0 1-3.4 3.4h0A3.4 3.4 0 0 1 4.6 7.4V6ZM8 10.8V13.2"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
    />
  </svg>
)
