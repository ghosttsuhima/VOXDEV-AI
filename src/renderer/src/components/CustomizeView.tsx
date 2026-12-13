import React, { useMemo, useState } from 'react'
import './CustomizeView.css'

type CustomizeTab = 'Plugins' | 'MCPs' | 'Skills' | 'Subagents' | 'Rules' | 'Commands' | 'Hooks'

interface CatalogItem {
  id: string
  name: string
  description: string
  category: CustomizeTab
  scope: 'User' | 'Workspace'
  installed: boolean
}

const TABS: CustomizeTab[] = [
  'Plugins',
  'MCPs',
  'Skills',
  'Subagents',
  'Rules',
  'Commands',
  'Hooks'
]

const INITIAL_CATALOG: CatalogItem[] = [
  {
    id: 'mcp-github',
    name: 'GitHub MCP Server',
    description: 'Read issues, PRs, branches, and repository metadata directly from the agent.',
    category: 'MCPs',
    scope: 'User',
    installed: false
  },
  {
    id: 'mcp-sqlite',
    name: 'SQLite Local Inspector',
    description: 'Query local SQLite databases and inspect schemas inside VOXDEV AI.',
    category: 'MCPs',
    scope: 'Workspace',
    installed: false
  },
  {
    id: 'skill-react-ts',
    name: 'React + TypeScript Refactor',
    description: 'Safely extract hooks, convert components, and enforce strict typing.',
    category: 'Skills',
    scope: 'User',
    installed: false
  },
  {
    id: 'subagent-reviewer',
    name: 'Code Review Subagent',
    description: 'Audits diffs for security leaks, race conditions, and missing edge cases.',
    category: 'Subagents',
    scope: 'Workspace',
    installed: false
  },
  {
    id: 'rule-no-any',
    name: 'Strict TypeScript Rules',
    description: 'Prevents implicit any and enforces clean CSS module conventions.',
    category: 'Rules',
    scope: 'Workspace',
    installed: false
  },
  {
    id: 'cmd-gen-tests',
    name: '/generate-tests',
    description: 'Generates unit tests for the currently open TypeScript file.',
    category: 'Commands',
    scope: 'User',
    installed: false
  },
  {
    id: 'hook-precommit',
    name: 'Pre-Commit Format Hook',
    description: 'Runs type-check and formatter automatically before committing.',
    category: 'Hooks',
    scope: 'Workspace',
    installed: false
  },
  {
    id: 'plugin-electron-kit',
    name: 'Electron DevTools Bundle',
    description: 'Bundles IPC inspector, preload generator, and packaging commands.',
    category: 'Plugins',
    scope: 'User',
    installed: false
  }
]

export const CustomizeView: React.FC = () => {
  const [searchQuery, setSearchQuery] = useState('')
  const [activeTab, setActiveTab] = useState<CustomizeTab>('Plugins')
  const [scope, setScope] = useState<'User' | 'Workspace'>('User')
  const [scopeMenuOpen, setScopeMenuOpen] = useState(false)
  const [browsingMarketplace, setBrowsingMarketplace] = useState(false)
  const [items, setItems] = useState<CatalogItem[]>(INITIAL_CATALOG)

  const normalized = searchQuery.trim().toLowerCase()

  const visibleItems = useMemo(() => {
    return items.filter((item) => {
      const matchesTab = item.category === activeTab
      const matchesSearch =
        !normalized ||
        item.name.toLowerCase().includes(normalized) ||
        item.description.toLowerCase().includes(normalized)
      const matchesMode = browsingMarketplace || normalized.length > 0 ? true : item.installed
      return matchesTab && matchesSearch && matchesMode
    })
  }, [items, activeTab, normalized, browsingMarketplace])

  const toggleInstall = (id: string): void => {
    setItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, installed: !item.installed } : item))
    )
  }

  return (
    <div className="cust-view" onClick={() => scopeMenuOpen && setScopeMenuOpen(false)}>
      <div className="cust-container">
        {/* Top Search Row */}
        <div className="cust-search-row">
          <div className="cust-search-box">
            <svg
              width="14"
              height="14"
              viewBox="0 0 16 16"
              fill="none"
              className="cust-search-icon"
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
              type="text"
              placeholder="Search Plugins, Skills, MCPs..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            {searchQuery && (
              <button
                type="button"
                className="cust-clear-btn"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
              >
                ×
              </button>
            )}
          </div>

          <button
            type="button"
            className={`cust-marketplace-btn ${browsingMarketplace ? 'is-active' : ''}`}
            onClick={() => setBrowsingMarketplace((prev) => !prev)}
          >
            {browsingMarketplace ? 'Installed Only' : 'Browse Marketplace'}
          </button>
        </div>

        {/* Filter & Tabs Row */}
        <div className="cust-tabs-row">
          <div className="cust-scope-wrap" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="cust-scope-pill"
              onClick={() => setScopeMenuOpen((prev) => !prev)}
            >
              <svg width="13" height="13" viewBox="0 0 16 16" fill="none">
                <circle cx="8" cy="5.2" r="2.6" stroke="currentColor" strokeWidth="1.2" />
                <path
                  d="M3 13.2C3.6 10.7 5.5 9.4 8 9.4C10.5 9.4 12.4 10.7 13 13.2"
                  stroke="currentColor"
                  strokeWidth="1.2"
                  strokeLinecap="round"
                />
              </svg>
              <span>{scope}</span>
              <svg width="11" height="11" viewBox="0 0 12 12" fill="none">
                <path
                  d="M3 4.5L6 7.5L9 4.5"
                  stroke="currentColor"
                  strokeWidth="1.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>

            {scopeMenuOpen && (
              <div className="cust-scope-menu">
                {(['User', 'Workspace'] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    className={scope === s ? 'is-selected' : ''}
                    onClick={() => {
                      setScope(s)
                      setScopeMenuOpen(false)
                    }}
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="cust-tabs-divider" />

          <div className="cust-tabs-list">
            {TABS.map((tab) => (
              <button
                key={tab}
                type="button"
                className={`cust-tab-pill ${activeTab === tab ? 'is-active' : ''}`}
                onClick={() => setActiveTab(tab)}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>

        {/* Content Area */}
        {visibleItems.length === 0 ? (
          <div className="cust-empty-card">
            <h3>
              {normalized
                ? `No ${activeTab} matching "${searchQuery}"`
                : `Extend VOXDEV AI with ${activeTab}`}
            </h3>
            <p>
              {normalized
                ? 'Try a different keyword or switch tabs to search other categories.'
                : 'Plugins bundle rules, skills, subagents, commands, MCP servers, and hooks into one installable package.'}
              {!normalized && (
                <>
                  {' '}
                  <button
                    type="button"
                    className="cust-learn-link"
                    onClick={() => setBrowsingMarketplace(true)}
                  >
                    Learn more
                  </button>
                </>
              )}
            </p>
            <button
              type="button"
              className="cust-add-btn"
              onClick={() => {
                setSearchQuery('')
                setBrowsingMarketplace(true)
              }}
            >
              + Add
            </button>
          </div>
        ) : (
          <div className="cust-grid">
            {visibleItems.map((item) => (
              <div key={item.id} className="cust-item-card">
                <div className="cust-item-card__info">
                  <div className="cust-item-card__title">
                    <span>{item.name}</span>
                    <span className="cust-badge">{item.scope}</span>
                  </div>
                  <p>{item.description}</p>
                </div>
                <button
                  type="button"
                  className={`cust-install-btn ${item.installed ? 'is-installed' : ''}`}
                  onClick={() => toggleInstall(item.id)}
                >
                  {item.installed ? 'Installed' : '+ Add'}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

export default CustomizeView
