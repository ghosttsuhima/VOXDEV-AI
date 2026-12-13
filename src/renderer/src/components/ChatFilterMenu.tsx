import React, { useEffect, useRef, useState } from 'react'
import './ChatFilterMenu.css'

export type GroupingOption = 'Updated' | 'Created' | 'Repository' | 'None'
export type OrderingOption = 'Newest First' | 'Oldest First' | 'Alphabetical'

export interface ChatFilterState {
  grouping: GroupingOption
  ordering: OrderingOption
  show: Record<string, boolean>
  status: Record<string, boolean>
  pr: Record<string, boolean>
  environment: Record<string, boolean>
  source: Record<string, boolean>
  archived: boolean
}

interface ChatFilterMenuProps {
  onFilterChange?: (filters: ChatFilterState) => void
  onMarkAllAsRead?: () => void
}

type SubmenuKey =
  'grouping' | 'ordering' | 'show' | 'status' | 'pr' | 'environment' | 'source' | null

const STATUS_ITEMS = [
  { key: 'needs-attention', label: 'Needs Attention', color: '#eab308' },
  { key: 'error', label: 'Error', color: '#ef4444' },
  { key: 'unread', label: 'Unread', color: '#3b82f6' },
  { key: 'working', label: 'Working', color: '#a3a3a3' },
  { key: 'draft', label: 'Draft', color: '#737373' },
  { key: 'done', label: 'Done', color: '#22c55e' }
]

const PR_ITEMS = [
  { key: 'pr-draft', label: 'PR Draft', color: '#8a8a8a' },
  { key: 'pr-open', label: 'PR Open', color: '#22c55e' },
  { key: 'pr-merged', label: 'PR Merged', color: '#a855f7' },
  { key: 'pr-closed', label: 'PR Closed', color: '#ef4444' },
  { key: 'no-pr', label: 'No PR', color: '#737373' }
]

const ENV_ITEMS = [
  { key: 'cloud', label: 'Cloud' },
  { key: 'local', label: 'Local' }
]

const SOURCE_ITEMS = [
  { key: 'ide', label: 'IDE' },
  { key: 'cli', label: 'CLI' },
  { key: 'web', label: 'Web' }
]

const SHOW_ITEMS = [
  { key: 'branch', label: 'Branch Name' },
  { key: 'timestamp', label: 'Timestamps' },
  { key: 'pr-badge', label: 'PR Badges' }
]

const GROUPING_OPTIONS: GroupingOption[] = ['Updated', 'Created', 'Repository', 'None']
const ORDERING_OPTIONS: OrderingOption[] = ['Newest First', 'Oldest First', 'Alphabetical']

const CheckIcon = (): React.JSX.Element => (
  <svg width="12" height="12" viewBox="0 0 16 16" fill="none" className="cfm-check">
    <path
      d="M3.2 8.4L6.4 11.6L12.8 4.8"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
)

const ChevronRight = (): React.JSX.Element => (
  <svg width="12" height="12" viewBox="0 0 16 16" fill="none" className="cfm-chevron">
    <path
      d="M6 3.5L10.5 8L6 12.5"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
)

export const ChatFilterMenu: React.FC<ChatFilterMenuProps> = ({
  onFilterChange,
  onMarkAllAsRead
}) => {
  const [isOpen, setIsOpen] = useState(false)
  const [activeSubmenu, setActiveSubmenu] = useState<SubmenuKey>(null)
  const containerRef = useRef<HTMLDivElement | null>(null)

  const [filters, setFilters] = useState<ChatFilterState>({
    grouping: 'Updated',
    ordering: 'Newest First',
    show: { branch: true, timestamp: true, 'pr-badge': true },
    status: {
      'needs-attention': true,
      error: true,
      unread: true,
      working: true,
      draft: true,
      done: true
    },
    pr: {
      'pr-draft': true,
      'pr-open': true,
      'pr-merged': true,
      'pr-closed': true,
      'no-pr': true
    },
    environment: {
      cloud: true,
      local: true
    },
    source: {
      ide: true,
      cli: true,
      web: true
    },
    archived: false
  })

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent): void => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false)
        setActiveSubmenu(null)
      }
    }

    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        setIsOpen(false)
        setActiveSubmenu(null)
      }
    }

    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [])

  const updateFilters = (next: ChatFilterState): void => {
    setFilters(next)
    onFilterChange?.(next)
  }

  const toggleGroupFlag = (
    group: 'show' | 'status' | 'pr' | 'environment' | 'source',
    key: string
  ): void => {
    updateFilters({
      ...filters,
      [group]: {
        ...filters[group],
        [key]: !filters[group][key]
      }
    })
  }

  const renderStatusIcon = (key: string, color: string): React.JSX.Element => {
    if (key === 'done') {
      return (
        <svg width="13" height="13" viewBox="0 0 16 16" fill="none">
          <circle cx="8" cy="8" r="6" stroke={color} strokeWidth="1.3" />
          <path
            d="M5.5 8.2L7.2 9.9L10.8 6.2"
            stroke={color}
            strokeWidth="1.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )
    }
    if (key === 'error') {
      return (
        <svg width="13" height="13" viewBox="0 0 16 16" fill="none">
          <circle cx="8" cy="8" r="6" stroke={color} strokeWidth="1.3" />
          <path d="M8 5V8.5M8 11H8.01" stroke={color} strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      )
    }
    if (key === 'working') {
      return (
        <svg width="13" height="13" viewBox="0 0 16 16" fill="none">
          <circle cx="8" cy="8" r="5.5" stroke={color} strokeWidth="1.3" strokeDasharray="3 2.5" />
        </svg>
      )
    }
    return (
      <svg width="13" height="13" viewBox="0 0 16 16" fill="none">
        <circle
          cx="8"
          cy="8"
          r="4"
          fill={key === 'draft' ? 'none' : color}
          stroke={color}
          strokeWidth="1.3"
        />
      </svg>
    )
  }

  const renderPrIcon = (key: string, color: string): React.JSX.Element => {
    if (key === 'no-pr') {
      return (
        <svg width="13" height="13" viewBox="0 0 16 16" fill="none">
          <circle cx="8" cy="8" r="5.5" stroke={color} strokeWidth="1.2" />
          <line x1="4.5" y1="11.5" x2="11.5" y2="4.5" stroke={color} strokeWidth="1.2" />
        </svg>
      )
    }
    return (
      <svg width="13" height="13" viewBox="0 0 16 16" fill="none">
        <circle cx="4.5" cy="4" r="1.6" stroke={color} strokeWidth="1.2" />
        <circle cx="4.5" cy="12" r="1.6" stroke={color} strokeWidth="1.2" />
        <circle cx="11.5" cy="12" r="1.6" stroke={color} strokeWidth="1.2" />
        <path
          d="M4.5 5.6V10.4M11.5 10.4V6.5C11.5 5 10.5 4 9 4H7.5"
          stroke={color}
          strokeWidth="1.2"
          strokeLinecap="round"
        />
      </svg>
    )
  }

  const renderEnvIcon = (key: string): React.JSX.Element => {
    if (key === 'cloud') {
      return (
        <svg width="13" height="13" viewBox="0 0 16 16" fill="none">
          <path
            d="M4.5 12H11.8C13.2 12 14.2 11 14.2 9.7C14.2 8.5 13.3 7.5 12.1 7.4C11.8 5.2 10 3.6 7.8 3.6C5.8 3.6 4.1 5 3.7 6.9C2.5 7.2 1.8 8.2 1.8 9.4C1.8 10.9 3 12 4.5 12Z"
            stroke="currentColor"
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
        </svg>
      )
    }
    return (
      <svg width="13" height="13" viewBox="0 0 16 16" fill="none">
        <rect
          x="2.5"
          y="3"
          width="11"
          height="7.5"
          rx="1"
          stroke="currentColor"
          strokeWidth="1.2"
        />
        <path d="M1 12.5H15" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      </svg>
    )
  }

  return (
    <div className="cfm-root" ref={containerRef}>
      {/* Trigger Button (Bottom-right of sidebar footer) */}
      <button
        type="button"
        className={`ide-icon-btn ${isOpen ? 'is-active' : ''}`}
        title="Filter & Display Options"
        onClick={() => {
          setIsOpen((prev) => !prev)
          setActiveSubmenu(null)
        }}
      >
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
          <path
            d="M2.5 4.5H13.5M4.5 8H11.5M6.5 11.5H9.5"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeLinecap="round"
          />
        </svg>
      </button>

      {/* Main Popover */}
      {isOpen && (
        <div className="cfm-popover" role="menu">
          {/* Grouping */}
          <div
            className={`cfm-row ${activeSubmenu === 'grouping' ? 'is-hovered' : ''}`}
            onMouseEnter={() => setActiveSubmenu('grouping')}
            onClick={() => setActiveSubmenu(activeSubmenu === 'grouping' ? null : 'grouping')}
          >
            <span>Grouping</span>
            <span className="cfm-row__right">
              <span className="cfm-row__value">{filters.grouping}</span>
              <ChevronRight />
            </span>

            {activeSubmenu === 'grouping' && (
              <div className="cfm-submenu" onClick={(e) => e.stopPropagation()}>
                {GROUPING_OPTIONS.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    className="cfm-subitem"
                    onClick={() => updateFilters({ ...filters, grouping: opt })}
                  >
                    <span>{opt}</span>
                    {filters.grouping === opt && <CheckIcon />}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Ordering */}
          <div
            className={`cfm-row ${activeSubmenu === 'ordering' ? 'is-hovered' : ''}`}
            onMouseEnter={() => setActiveSubmenu('ordering')}
            onClick={() => setActiveSubmenu(activeSubmenu === 'ordering' ? null : 'ordering')}
          >
            <span>Ordering</span>
            <ChevronRight />

            {activeSubmenu === 'ordering' && (
              <div className="cfm-submenu" onClick={(e) => e.stopPropagation()}>
                {ORDERING_OPTIONS.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    className="cfm-subitem"
                    onClick={() => updateFilters({ ...filters, ordering: opt })}
                  >
                    <span>{opt}</span>
                    {filters.ordering === opt && <CheckIcon />}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Show */}
          <div
            className={`cfm-row ${activeSubmenu === 'show' ? 'is-hovered' : ''}`}
            onMouseEnter={() => setActiveSubmenu('show')}
            onClick={() => setActiveSubmenu(activeSubmenu === 'show' ? null : 'show')}
          >
            <span>Show</span>
            <ChevronRight />

            {activeSubmenu === 'show' && (
              <div className="cfm-submenu" onClick={(e) => e.stopPropagation()}>
                {SHOW_ITEMS.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    className="cfm-subitem"
                    onClick={() => toggleGroupFlag('show', item.key)}
                  >
                    <span>{item.label}</span>
                    {filters.show[item.key] && <CheckIcon />}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="cfm-divider" />
          <div className="cfm-section-label">Filters</div>

          {/* Status */}
          <div
            className={`cfm-row ${activeSubmenu === 'status' ? 'is-hovered' : ''}`}
            onMouseEnter={() => setActiveSubmenu('status')}
            onClick={() => setActiveSubmenu(activeSubmenu === 'status' ? null : 'status')}
          >
            <span>Status</span>
            <ChevronRight />

            {activeSubmenu === 'status' && (
              <div className="cfm-submenu cfm-submenu--wide" onClick={(e) => e.stopPropagation()}>
                {STATUS_ITEMS.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    className="cfm-subitem"
                    onClick={() => toggleGroupFlag('status', item.key)}
                  >
                    <span className="cfm-subitem__left">
                      {renderStatusIcon(item.key, item.color)}
                      <span>{item.label}</span>
                    </span>
                    {filters.status[item.key] && <CheckIcon />}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* PR */}
          <div
            className={`cfm-row ${activeSubmenu === 'pr' ? 'is-hovered' : ''}`}
            onMouseEnter={() => setActiveSubmenu('pr')}
            onClick={() => setActiveSubmenu(activeSubmenu === 'pr' ? null : 'pr')}
          >
            <span>PR</span>
            <ChevronRight />

            {activeSubmenu === 'pr' && (
              <div className="cfm-submenu" onClick={(e) => e.stopPropagation()}>
                {PR_ITEMS.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    className="cfm-subitem"
                    onClick={() => toggleGroupFlag('pr', item.key)}
                  >
                    <span className="cfm-subitem__left">
                      {renderPrIcon(item.key, item.color)}
                      <span>{item.label}</span>
                    </span>
                    {filters.pr[item.key] && <CheckIcon />}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Environment */}
          <div
            className={`cfm-row ${activeSubmenu === 'environment' ? 'is-hovered' : ''}`}
            onMouseEnter={() => setActiveSubmenu('environment')}
            onClick={() => setActiveSubmenu(activeSubmenu === 'environment' ? null : 'environment')}
          >
            <span>Environment</span>
            <ChevronRight />

            {activeSubmenu === 'environment' && (
              <div className="cfm-submenu" onClick={(e) => e.stopPropagation()}>
                {ENV_ITEMS.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    className="cfm-subitem"
                    onClick={() => toggleGroupFlag('environment', item.key)}
                  >
                    <span className="cfm-subitem__left">
                      {renderEnvIcon(item.key)}
                      <span>{item.label}</span>
                    </span>
                    {filters.environment[item.key] && <CheckIcon />}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Source */}
          <div
            className={`cfm-row ${activeSubmenu === 'source' ? 'is-hovered' : ''}`}
            onMouseEnter={() => setActiveSubmenu('source')}
            onClick={() => setActiveSubmenu(activeSubmenu === 'source' ? null : 'source')}
          >
            <span>Source</span>
            <ChevronRight />

            {activeSubmenu === 'source' && (
              <div className="cfm-submenu" onClick={(e) => e.stopPropagation()}>
                {SOURCE_ITEMS.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    className="cfm-subitem"
                    onClick={() => toggleGroupFlag('source', item.key)}
                  >
                    <span>{item.label}</span>
                    {filters.source[item.key] && <CheckIcon />}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Archived */}
          <button
            type="button"
            className="cfm-row cfm-row--button"
            onMouseEnter={() => setActiveSubmenu(null)}
            onClick={() => updateFilters({ ...filters, archived: !filters.archived })}
          >
            <span>Archived</span>
            {filters.archived && <CheckIcon />}
          </button>

          <div className="cfm-divider" />

          {/* Mark All as Read */}
          <button
            type="button"
            className="cfm-row cfm-row--button"
            onMouseEnter={() => setActiveSubmenu(null)}
            onClick={() => {
              onMarkAllAsRead?.()
              setIsOpen(false)
            }}
          >
            <span>Mark All as Read</span>
          </button>
        </div>
      )}
    </div>
  )
}

export default ChatFilterMenu
