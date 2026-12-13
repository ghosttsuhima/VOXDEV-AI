import React, { useEffect, useMemo, useRef, useState } from 'react'
import './RightFilesPanel.css'

interface FileNode {
  id: string
  name: string
  path: string
  type: 'file' | 'folder'
  content?: string
  children?: FileNode[]
}

interface EditorSettings {
  lineNumbers: boolean
  wordWrap: boolean
  gitBlame: boolean
  autoSave: boolean
  formatOnSave: boolean
  keybindings: 'Default' | 'Vim' | 'Emacs'
  aiTab: boolean
}

interface RightFilesPanelProps {
  projectPath?: string
  onClose: () => void
}

const INITIAL_TREE: FileNode[] = [
  {
    id: 'dir-backend',
    name: 'Backend',
    path: 'Backend',
    type: 'folder',
    children: [
      {
        id: 'file-server',
        name: 'server.ts',
        path: 'Backend/server.ts',
        type: 'file',
        content: `import http from "http";\n\nconst PORT = 4000;\n\nhttp.createServer((_req, res) => {\n  res.writeHead(200, { "Content-Type": "application/json" });\n  res.end(JSON.stringify({ status: "ok", app: "VOXDEV AI" }));\n}).listen(PORT);\n`
      }
    ]
  },
  {
    id: 'dir-frontend',
    name: 'Frontend',
    path: 'Frontend',
    type: 'folder',
    children: [
      {
        id: 'file-app',
        name: 'App.tsx',
        path: 'Frontend/App.tsx',
        type: 'file',
        content: `import React from "react";\n\nexport const App: React.FC = () => {\n  return <main>VOXDEV AI Workspace</main>;\n};\n`
      }
    ]
  },
  {
    id: 'file-gitignore',
    name: '.gitignore',
    path: '.gitignore',
    type: 'file',
    content: `node_modules/\ndist/\ndist-electron/\nrelease/\n.env\n*.log\n*.sqlite\n`
  }
]

export const RightFilesPanel: React.FC<RightFilesPanelProps> = ({
  projectPath = 'C:\\Projects\\VOXDEV-AI',
  onClose
}) => {
  const [tree, setTree] = useState<FileNode[]>(INITIAL_TREE)
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({
    'dir-backend': false,
    'dir-frontend': false
  })

  const [isExpanded, setIsExpanded] = useState(false)
  const [showFileTree, setShowFileTree] = useState(true)
  const [searchQuery, setSearchQuery] = useState('')
  const [menuOpen, setMenuOpen] = useState(false)
  const [keybindingMenuOpen, setKeybindingMenuOpen] = useState(false)
  const [toast, setToast] = useState<string | null>(null)

  // Open file & history state
  const [activeFile, setActiveFile] = useState<FileNode | null>(null)
  const [draftContent, setDraftContent] = useState('')
  const [recents, setRecents] = useState<FileNode[]>([])
  const [history, setHistory] = useState<(FileNode | null)[]>([null])
  const [historyIndex, setHistoryIndex] = useState(0)

  const [settings, setSettings] = useState<EditorSettings>({
    lineNumbers: true,
    wordWrap: false,
    gitBlame: false,
    autoSave: false,
    formatOnSave: false,
    keybindings: 'Default',
    aiTab: true
  })

  const menuRef = useRef<HTMLDivElement | null>(null)
  const searchInputRef = useRef<HTMLInputElement | null>(null)

  const showToast = (msg: string): void => {
    setToast(msg)
    setTimeout(() => setToast(null), 1800)
  }

  // Flatten all files for live search
  const allFiles = useMemo(() => {
    const list: FileNode[] = []
    const walk = (nodes: FileNode[]): void => {
      for (const n of nodes) {
        if (n.type === 'file') list.push(n)
        if (n.children) walk(n.children)
      }
    }
    walk(tree)
    return list
  }, [tree])

  const normalizedQuery = searchQuery.trim().toLowerCase()

  const filteredFiles = useMemo(() => {
    if (!normalizedQuery) return []
    return allFiles.filter(
      (f) =>
        f.name.toLowerCase().includes(normalizedQuery) ||
        f.path.toLowerCase().includes(normalizedQuery)
    )
  }, [allFiles, normalizedQuery])

  const openFile = (file: FileNode, pushHistory = true): void => {
    setActiveFile(file)
    setDraftContent(file.content ?? '')
    setRecents((prev) => [file, ...prev.filter((r) => r.id !== file.id)].slice(0, 6))
    if (pushHistory) {
      const nextHistory = history.slice(0, historyIndex + 1)
      nextHistory.push(file)
      setHistory(nextHistory)
      setHistoryIndex(nextHistory.length - 1)
    }
  }

  const navigateHistory = (dir: -1 | 1): void => {
    const nextIdx = historyIndex + dir
    if (nextIdx < 0 || nextIdx >= history.length) return
    setHistoryIndex(nextIdx)
    const target = history[nextIdx]
    setActiveFile(target)
    setDraftContent(target?.content ?? '')
  }

  const updateFileContentInTree = (nodes: FileNode[], id: string, content: string): FileNode[] =>
    nodes.map((node) => {
      if (node.id === id) return { ...node, content }
      if (node.children) {
        return { ...node, children: updateFileContentInTree(node.children, id, content) }
      }
      return node
    })

  const handleSaveFile = (): void => {
    if (!activeFile) return
    const finalContent = settings.formatOnSave
      ? draftContent
          .split('\n')
          .map((line) => line.replace(/\s+$/, ''))
          .join('\n')
      : draftContent
    setDraftContent(finalContent)
    setTree((prev) => updateFileContentInTree(prev, activeFile.id, finalContent))
    setActiveFile({ ...activeFile, content: finalContent })
    showToast(`Saved ${activeFile.name}`)
  }

  const handleDiscardChanges = (): void => {
    if (!activeFile) return
    setDraftContent(activeFile.content ?? '')
    showToast('Discarded unsaved changes')
  }

  const handleCopyRelativePath = async (): Promise<void> => {
    if (!activeFile) return
    try {
      await navigator.clipboard.writeText(activeFile.path)
      showToast(`Copied: ${activeFile.path}`)
    } catch {
      showToast(activeFile.path)
    }
  }

  const handleCreateNewFile = (): void => {
    const count = allFiles.length + 1
    const newFile: FileNode = {
      id: `file-untitled-${Date.now()}`,
      name: `untitled-${count}.ts`,
      path: `untitled-${count}.ts`,
      type: 'file',
      content: `// New file created in VOXDEV AI\n`
    }
    setTree((prev) => [...prev, newFile])
    openFile(newFile)
  }

  const handleEditorChange = (value: string): void => {
    setDraftContent(value)
    if (settings.autoSave && activeFile) {
      setTree((prev) => updateFileContentInTree(prev, activeFile.id, value))
      setActiveFile({ ...activeFile, content: value })
    }
  }

  const toggleSetting = (key: keyof Omit<EditorSettings, 'keybindings'>): void => {
    setSettings((prev) => ({ ...prev, [key]: !prev[key] }))
  }

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent): void => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false)
        setKeybindingMenuOpen(false)
      }
    }
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        setMenuOpen(false)
        setKeybindingMenuOpen(false)
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && activeFile) {
        e.preventDefault()
        handleSaveFile()
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleKeyDown)
    }
  })

  const hasUnsavedChanges = activeFile !== null && draftContent !== (activeFile.content ?? '')

  const renderTreeNodes = (nodes: FileNode[], depth = 0): React.JSX.Element[] =>
    nodes.map((node) => {
      if (node.type === 'folder') {
        const isOpen = !!expandedFolders[node.id]
        return (
          <div key={node.id}>
            <button
              type="button"
              className="rfp-tree-row"
              style={{ paddingLeft: 10 + depth * 14 }}
              onClick={() => setExpandedFolders((prev) => ({ ...prev, [node.id]: !prev[node.id] }))}
            >
              <svg width="13" height="13" viewBox="0 0 16 16" fill="none" className="rfp-tree-icon">
                <path
                  d="M2 4.2C2 3.5 2.5 3 3.2 3H6.2L7.5 4.4H12.8C13.5 4.4 14 4.9 14 5.6V11.8C14 12.5 13.5 13 12.8 13H3.2C2.5 13 2 12.5 2 11.8V4.2Z"
                  stroke="currentColor"
                  strokeWidth="1.2"
                />
              </svg>
              <span>{node.name}</span>
            </button>
            {isOpen && node.children && renderTreeNodes(node.children, depth + 1)}
          </div>
        )
      }

      const isSelected = activeFile?.id === node.id
      return (
        <button
          key={node.id}
          type="button"
          className={`rfp-tree-row ${isSelected ? 'is-selected' : ''}`}
          style={{ paddingLeft: 10 + depth * 14 }}
          onClick={() => openFile(node)}
        >
          <svg width="13" height="13" viewBox="0 0 16 16" fill="none" className="rfp-tree-icon">
            <path
              d="M4 2.5H9.5L12.5 5.5V13.5H4V2.5Z"
              stroke="currentColor"
              strokeWidth="1.2"
              strokeLinejoin="round"
            />
          </svg>
          <span>{node.name}</span>
        </button>
      )
    })

  return (
    <section className={`rfp-panel ${isExpanded ? 'is-expanded' : ''}`}>
      {/* Top Tab Header */}
      <div className="rfp-tabbar">
        <div className="rfp-tabbar__left">
          <button
            type="button"
            className="rfp-tab is-active"
            onClick={() => {
              setActiveFile(null)
              const next = history.slice(0, historyIndex + 1)
              next.push(null)
              setHistory(next)
              setHistoryIndex(next.length - 1)
            }}
          >
            <svg width="13" height="13" viewBox="0 0 16 16" fill="none">
              <path
                d="M4 2.5H9.5L12.5 5.5V13.5H4V2.5Z"
                stroke="currentColor"
                strokeWidth="1.2"
                strokeLinejoin="round"
              />
            </svg>
            <span>{activeFile ? activeFile.name : 'Files'}</span>
            {hasUnsavedChanges && <span className="rfp-dirty-dot" title="Unsaved changes" />}
          </button>

          <button
            type="button"
            className="rfp-icon-btn"
            title="New File Tab"
            onClick={handleCreateNewFile}
          >
            <svg width="13" height="13" viewBox="0 0 16 16" fill="none">
              <path
                d="M8 3V13M3 8H13"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>

        <div className="rfp-tabbar__right">
          <button
            type="button"
            className={`rfp-icon-btn ${isExpanded ? 'is-active' : ''}`}
            title={isExpanded ? 'Restore Width' : 'Expand Panel'}
            onClick={() => setIsExpanded((prev) => !prev)}
          >
            <svg width="13" height="13" viewBox="0 0 16 16" fill="none">
              <path
                d="M3 6V3H6M10 3H13V6M13 10V13H10M6 13H3V10"
                stroke="currentColor"
                strokeWidth="1.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
          <button
            type="button"
            className="rfp-icon-btn"
            title="Close Right Panel"
            onClick={onClose}
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
              <rect
                x="1.5"
                y="2.5"
                width="13"
                height="11"
                rx="1.5"
                stroke="currentColor"
                strokeWidth="1.2"
              />
              <line
                x1="10.5"
                y1="2.5"
                x2="10.5"
                y2="13.5"
                stroke="currentColor"
                strokeWidth="1.2"
              />
            </svg>
          </button>
        </div>
      </div>

      {/* Sub-Toolbar */}
      <div className="rfp-subbar">
        <div className="rfp-subbar__left">
          <button
            type="button"
            className="rfp-icon-btn"
            disabled={historyIndex <= 0}
            title="Back"
            onClick={() => navigateHistory(-1)}
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
              <path
                d="M9.5 3.5L5 8L9.5 12.5M5.5 8H13"
                stroke="currentColor"
                strokeWidth="1.3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
          <button
            type="button"
            className="rfp-icon-btn"
            disabled={historyIndex >= history.length - 1}
            title="Forward"
            onClick={() => navigateHistory(1)}
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
              <path
                d="M6.5 3.5L11 8L6.5 12.5M10.5 8H3"
                stroke="currentColor"
                strokeWidth="1.3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </div>

        <div className="rfp-subbar__right" ref={menuRef}>
          {/* More (...) Menu */}
          <div className="rfp-menu-wrap">
            <button
              type="button"
              className={`rfp-icon-btn ${menuOpen ? 'is-active' : ''}`}
              title="Editor Options"
              onClick={() => {
                setMenuOpen((prev) => !prev)
                setKeybindingMenuOpen(false)
              }}
            >
              <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
                <circle cx="3.5" cy="8" r="1.1" />
                <circle cx="8" cy="8" r="1.1" />
                <circle cx="12.5" cy="8" r="1.1" />
              </svg>
            </button>

            {menuOpen && (
              <div className="rfp-dropdown" role="menu">
                <button
                  type="button"
                  className="rfp-dropdown__item"
                  disabled={!activeFile}
                  onClick={() => {
                    handleSaveFile()
                    setMenuOpen(false)
                  }}
                >
                  <span>Save File</span>
                  <span className="rfp-shortcut">Ctrl+S</span>
                </button>
                <button
                  type="button"
                  className="rfp-dropdown__item"
                  disabled={!hasUnsavedChanges}
                  onClick={() => {
                    handleDiscardChanges()
                    setMenuOpen(false)
                  }}
                >
                  <span>Discard Changes</span>
                </button>

                <div className="rfp-divider" />

                <button
                  type="button"
                  className="rfp-dropdown__item"
                  disabled={!activeFile}
                  onClick={() => {
                    handleCopyRelativePath()
                    setMenuOpen(false)
                  }}
                >
                  <span>Copy Relative Path</span>
                </button>

                <div className="rfp-divider" />

                {(
                  [
                    ['lineNumbers', 'Line Numbers'],
                    ['wordWrap', 'Word Wrap'],
                    ['gitBlame', 'Git Blame'],
                    ['autoSave', 'Auto Save'],
                    ['formatOnSave', 'Format on Save']
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    className="rfp-dropdown__item"
                    onClick={() => toggleSetting(key)}
                  >
                    <span>{label}</span>
                    <span className={`rfp-switch ${settings[key] ? 'is-on' : ''}`}>
                      <span className="rfp-switch__thumb" />
                    </span>
                  </button>
                ))}

                <div className="rfp-divider" />

                {/* Keybindings Submenu */}
                <div
                  className="rfp-dropdown__item rfp-dropdown__subtrigger"
                  onClick={() => setKeybindingMenuOpen((prev) => !prev)}
                >
                  <span>Keybindings</span>
                  <span className="rfp-subvalue">{settings.keybindings} ›</span>

                  {keybindingMenuOpen && (
                    <div className="rfp-submenu" onClick={(e) => e.stopPropagation()}>
                      {(['Default', 'Vim', 'Emacs'] as const).map((kb) => (
                        <button
                          key={kb}
                          type="button"
                          className={`rfp-dropdown__item ${settings.keybindings === kb ? 'is-selected' : ''}`}
                          onClick={() => {
                            setSettings((prev) => ({ ...prev, keybindings: kb }))
                            setKeybindingMenuOpen(false)
                            showToast(`Keybindings: ${kb}`)
                          }}
                        >
                          <span>{kb}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* VOXDEV AI Tab Toggle */}
                <button
                  type="button"
                  className="rfp-dropdown__item"
                  onClick={() => toggleSetting('aiTab')}
                >
                  <span>VOXDEV AI Tab</span>
                  <span className={`rfp-switch ${settings.aiTab ? 'is-on' : ''}`}>
                    <span className="rfp-switch__thumb" />
                  </span>
                </button>
              </div>
            )}
          </div>

          {/* Search Focus Button */}
          <button
            type="button"
            className="rfp-icon-btn"
            title="Search Files"
            onClick={() => {
              setActiveFile(null)
              setTimeout(() => searchInputRef.current?.focus(), 20)
            }}
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
              <circle cx="7" cy="7" r="4.8" stroke="currentColor" strokeWidth="1.3" />
              <path
                d="M10.8 10.8L14 14"
                stroke="currentColor"
                strokeWidth="1.3"
                strokeLinecap="round"
              />
            </svg>
          </button>

          {/* Toggle File Tree Sidebar */}
          <button
            type="button"
            className={`rfp-icon-btn ${showFileTree ? 'is-active' : ''}`}
            title="Toggle File Explorer"
            onClick={() => setShowFileTree((prev) => !prev)}
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
              <rect
                x="1.5"
                y="2.5"
                width="13"
                height="11"
                rx="1.5"
                stroke="currentColor"
                strokeWidth="1.2"
              />
              <line
                x1="10.5"
                y1="2.5"
                x2="10.5"
                y2="13.5"
                stroke="currentColor"
                strokeWidth="1.2"
              />
            </svg>
          </button>
        </div>
      </div>

      {/* Body: Main Files/Editor Area + Optional Right File Tree */}
      <div className="rfp-body">
        <div className="rfp-content">
          {activeFile ? (
            <div className="rfp-editor-wrap">
              <div className="rfp-editor-path">
                <span>{activeFile.path}</span>
                {settings.gitBlame && (
                  <span className="rfp-blame-pill">git blame: You • just now</span>
                )}
              </div>
              <div className="rfp-editor-area">
                {settings.lineNumbers && (
                  <div className="rfp-gutter" aria-hidden="true">
                    {draftContent.split('\n').map((_, idx) => (
                      <div key={idx}>{idx + 1}</div>
                    ))}
                  </div>
                )}
                <textarea
                  className={`rfp-textarea ${settings.wordWrap ? 'is-wrap' : ''}`}
                  value={draftContent}
                  onChange={(e) => handleEditorChange(e.target.value)}
                  spellCheck={false}
                />
              </div>
            </div>
          ) : (
            <div className="rfp-home">
              {/* Search Box */}
              <div className="rfp-search-box">
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 16 16"
                  fill="none"
                  className="rfp-search-icon"
                >
                  <circle cx="7" cy="7" r="4.8" stroke="currentColor" strokeWidth="1.3" />
                  <path
                    d="M10.8 10.8L14 14"
                    stroke="currentColor"
                    strokeWidth="1.3"
                    strokeLinecap="round"
                  />
                </svg>
                <input
                  ref={searchInputRef}
                  type="text"
                  placeholder="Files, folders..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>

              {/* Search Results OR Quick Actions + Recents */}
              {normalizedQuery ? (
                <div className="rfp-results">
                  {filteredFiles.length === 0 ? (
                    <div className="rfp-empty">No files matching &quot;{searchQuery}&quot;</div>
                  ) : (
                    filteredFiles.map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        className="rfp-action-row"
                        onClick={() => openFile(f)}
                      >
                        <span>{f.name}</span>
                        <span className="rfp-path-muted">{f.path}</span>
                      </button>
                    ))
                  )}
                </div>
              ) : (
                <>
                  <div className="rfp-actions">
                    {!showFileTree && (
                      <button
                        type="button"
                        className="rfp-action-row"
                        onClick={() => setShowFileTree(true)}
                      >
                        <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
                          <path
                            d="M2 4.2C2 3.5 2.5 3 3.2 3H6.2L7.5 4.4H12.8C13.5 4.4 14 4.9 14 5.6V11.8C14 12.5 13.5 13 12.8 13H3.2C2.5 13 2 12.5 2 11.8V4.2Z"
                            stroke="currentColor"
                            strokeWidth="1.2"
                          />
                        </svg>
                        <span>Browse Files</span>
                      </button>
                    )}

                    <button type="button" className="rfp-action-row" onClick={handleCreateNewFile}>
                      <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
                        <path
                          d="M4 2.5H9.5L12.5 5.5V13.5H4V2.5Z"
                          stroke="currentColor"
                          strokeWidth="1.2"
                          strokeLinejoin="round"
                        />
                        <path
                          d="M8 7V11M6 9H10"
                          stroke="currentColor"
                          strokeWidth="1.2"
                          strokeLinecap="round"
                        />
                      </svg>
                      <span>New File</span>
                    </button>
                  </div>

                  <div className="rfp-recents">
                    <div className="rfp-recents__title">Recents</div>
                    {recents.length === 0 ? (
                      <div className="rfp-recents__empty">No recent files opened</div>
                    ) : (
                      recents.map((file) => (
                        <button
                          key={file.id}
                          type="button"
                          className="rfp-action-row"
                          onClick={() => openFile(file)}
                        >
                          <span>{file.name}</span>
                          <span className="rfp-path-muted">{file.path}</span>
                        </button>
                      ))
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        {/* Collapsible File Tree */}
        {showFileTree && (
          <aside className="rfp-tree">
            <div className="rfp-tree__header" title={projectPath}>
              {projectPath}
            </div>
            <div className="rfp-tree__list">{renderTreeNodes(tree)}</div>
          </aside>
        )}
      </div>

      {toast && <div className="rfp-toast">{toast}</div>}
    </section>
  )
}

export default RightFilesPanel
