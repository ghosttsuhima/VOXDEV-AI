import React, { useEffect, useMemo, useRef, useState } from 'react'
import './WorkspacePickerPopover.css'

interface WorkspacePickerPopoverProps {
  onSelectProject?: (projectName: string) => void
  onSelectWorkspace?: (workspace: string) => void
  onUseExisting?: () => void
  onNewFolder?: () => void
}

const INITIAL_RECENTS = ['inventory-management', 'Classync-Study-Platform', 'nova-commerce-web']

const WORKSPACES = [
  { id: 'local', label: 'This Computer', type: 'local' as const },
  { id: 'remote', label: 'Remote', type: 'remote' as const }
]

export const WorkspacePickerPopover: React.FC<WorkspacePickerPopoverProps> = ({
  onSelectProject,
  onSelectWorkspace,
  onUseExisting,
  onNewFolder
}) => {
  const [isOpen, setIsOpen] = useState(false)
  const [query, setQuery] = useState('')
  const rootRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)

  const close = (): void => {
    setIsOpen(false)
    setQuery('')
  }

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent): void => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        close()
      }
    }
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') close()
    }
    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [])

  useEffect(() => {
    if (isOpen) {
      setTimeout(() => inputRef.current?.focus(), 20)
    }
  }, [isOpen])

  const normalized = query.trim().toLowerCase()

  const filteredRecents = useMemo(
    () => INITIAL_RECENTS.filter((item) => item.toLowerCase().includes(normalized)),
    [normalized]
  )

  const filteredWorkspaces = useMemo(
    () => WORKSPACES.filter((ws) => ws.label.toLowerCase().includes(normalized)),
    [normalized]
  )

  return (
    <div className="wpp-root" ref={rootRef}>
      <button
        type="button"
        className={`ide-icon-btn ${isOpen ? 'is-active' : ''}`}
        title="Open Repo or Workspace"
        onClick={() => setIsOpen((prev) => !prev)}
      >
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
          <path
            d="M2 4.2C2 3.5 2.5 3 3.2 3H6.2L7.5 4.4H12.8C13.5 4.4 14 4.9 14 5.6V11.8C14 12.5 13.5 13 12.8 13H3.2C2.5 13 2 12.5 2 11.8V4.2Z"
            stroke="currentColor"
            strokeWidth="1.2"
          />
          <path
            d="M11 7.2V10.4M9.4 8.8H12.6"
            stroke="currentColor"
            strokeWidth="1.2"
            strokeLinecap="round"
          />
        </svg>
      </button>

      {isOpen && (
        <div className="wpp-popover" role="dialog" aria-label="Select Workspace">
          {/* Search Input */}
          <div className="wpp-search">
            <svg
              width="14"
              height="14"
              viewBox="0 0 16 16"
              fill="none"
              className="wpp-search__icon"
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
              ref={inputRef}
              type="text"
              placeholder="Search repos, cloud environments..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          <div className="wpp-divider" />

          {/* Recents */}
          {filteredRecents.length > 0 && (
            <div className="wpp-section">
              <div className="wpp-section__title">Recents</div>
              {filteredRecents.map((repo) => (
                <button
                  key={repo}
                  type="button"
                  className="wpp-item"
                  onClick={() => {
                    onSelectProject?.(repo)
                    close()
                  }}
                >
                  <span className="wpp-item__left">
                    <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
                      <path
                        d="M2 4.2C2 3.5 2.5 3 3.2 3H6.2L7.5 4.4H12.8C13.5 4.4 14 4.9 14 5.6V11.8C14 12.5 13.5 13 12.8 13H3.2C2.5 13 2 12.5 2 11.8V4.2Z"
                        stroke="currentColor"
                        strokeWidth="1.2"
                      />
                    </svg>
                    <span>{repo}</span>
                  </span>
                </button>
              ))}
            </div>
          )}

          {filteredRecents.length > 0 && filteredWorkspaces.length > 0 && (
            <div className="wpp-divider" />
          )}

          {/* Workspaces */}
          {filteredWorkspaces.length > 0 && (
            <div className="wpp-section">
              <div className="wpp-section__title">Workspaces</div>
              {filteredWorkspaces.map((ws) => (
                <button
                  key={ws.id}
                  type="button"
                  className="wpp-item"
                  onClick={() => {
                    onSelectWorkspace?.(ws.label)
                    close()
                  }}
                >
                  <span className="wpp-item__left">
                    {ws.type === 'local' ? (
                      <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
                        <rect
                          x="2.5"
                          y="3"
                          width="11"
                          height="7.5"
                          rx="1"
                          stroke="currentColor"
                          strokeWidth="1.2"
                        />
                        <path
                          d="M1 12.5H15"
                          stroke="currentColor"
                          strokeWidth="1.2"
                          strokeLinecap="round"
                        />
                      </svg>
                    ) : (
                      <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
                        <path
                          d="M4.5 12H11.8C13.2 12 14.2 11 14.2 9.7C14.2 8.5 13.3 7.5 12.1 7.4C11.8 5.2 10 3.6 7.8 3.6C5.8 3.6 4.1 5 3.7 6.9C2.5 7.2 1.8 8.2 1.8 9.4C1.8 10.9 3 12 4.5 12Z"
                          stroke="currentColor"
                          strokeWidth="1.2"
                          strokeLinejoin="round"
                        />
                      </svg>
                    )}
                    <span>{ws.label}</span>
                  </span>
                  <svg
                    width="12"
                    height="12"
                    viewBox="0 0 16 16"
                    fill="none"
                    className="wpp-chevron"
                  >
                    <path
                      d="M6 3.5L10.5 8L6 12.5"
                      stroke="currentColor"
                      strokeWidth="1.3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </button>
              ))}
            </div>
          )}

          {filteredRecents.length === 0 && filteredWorkspaces.length === 0 && (
            <div className="wpp-empty">No matching repos or workspaces</div>
          )}

          <div className="wpp-divider" />

          {/* Bottom Actions */}
          <div className="wpp-section">
            <button
              type="button"
              className="wpp-item"
              onClick={() => {
                onUseExisting?.()
                close()
              }}
            >
              <span className="wpp-item__left">
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
                  <path
                    d="M2 4.2C2 3.5 2.5 3 3.2 3H6.2L7.5 4.4H12.8C13.5 4.4 14 4.9 14 5.6V11.8C14 12.5 13.5 13 12.8 13H3.2C2.5 13 2 12.5 2 11.8V4.2Z"
                    stroke="currentColor"
                    strokeWidth="1.2"
                  />
                </svg>
                <span>Use Existing...</span>
              </span>
              <svg width="12" height="12" viewBox="0 0 16 16" fill="none" className="wpp-chevron">
                <path
                  d="M6 3.5L10.5 8L6 12.5"
                  stroke="currentColor"
                  strokeWidth="1.3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>

            <button
              type="button"
              className="wpp-item"
              onClick={() => {
                onNewFolder?.()
                close()
              }}
            >
              <span className="wpp-item__left">
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
                  <path
                    d="M2 4.2C2 3.5 2.5 3 3.2 3H6.2L7.5 4.4H12.8C13.5 4.4 14 4.9 14 5.6V11.8C14 12.5 13.5 13 12.8 13H3.2C2.5 13 2 12.5 2 11.8V4.2Z"
                    stroke="currentColor"
                    strokeWidth="1.2"
                  />
                  <path
                    d="M11 7.2V10.4M9.4 8.8H12.6"
                    stroke="currentColor"
                    strokeWidth="1.2"
                    strokeLinecap="round"
                  />
                </svg>
                <span>New Folder</span>
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

export default WorkspacePickerPopover
