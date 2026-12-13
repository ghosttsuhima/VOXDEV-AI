import React, { useMemo, useState } from 'react'
import './AutomationsView.css'

interface IdeAutomation {
  id: string
  name: string
  description: string
  trigger: string
  lastRun: string
  enabled: boolean
}

const INITIAL_AUTOMATIONS: IdeAutomation[] = [
  {
    id: 'auto-lint-fix',
    name: 'Auto-Fix Lint & Type Errors on Save',
    description: 'Runs ESLint and TypeScript diagnostics automatically whenever a file is saved.',
    trigger: 'On File Save',
    lastRun: '2 mins ago',
    enabled: true
  },
  {
    id: 'auto-pr-review',
    name: 'PR Diff Security & Bug Reviewer',
    description: 'Scans staged git diffs for exposed secrets, unused imports, and logic bugs.',
    trigger: 'Before Git Commit',
    lastRun: '1 hour ago',
    enabled: true
  },
  {
    id: 'auto-test-runner',
    name: 'Affected Unit Test Runner',
    description: 'Executes only the unit tests impacted by your modified TypeScript modules.',
    trigger: 'On Branch Push',
    lastRun: 'Yesterday',
    enabled: false
  },
  {
    id: 'auto-dep-audit',
    name: 'Weekly Dependency & Vulnerability Audit',
    description:
      'Checks package.json for outdated Electron/React packages and proposes safe upgrades.',
    trigger: 'Every Monday 9:00 AM',
    lastRun: '3 days ago',
    enabled: false
  }
]

export const AutomationsView: React.FC = () => {
  const [searchQuery, setSearchQuery] = useState('')
  const [automations, setAutomations] = useState<IdeAutomation[]>(INITIAL_AUTOMATIONS)
  const [runningId, setRunningId] = useState<string | null>(null)

  const normalized = searchQuery.trim().toLowerCase()

  const filteredAutomations = useMemo(
    () =>
      automations.filter(
        (a) =>
          !normalized ||
          a.name.toLowerCase().includes(normalized) ||
          a.description.toLowerCase().includes(normalized) ||
          a.trigger.toLowerCase().includes(normalized)
      ),
    [automations, normalized]
  )

  const toggleAutomation = (id: string): void => {
    setAutomations((prev) => prev.map((a) => (a.id === id ? { ...a, enabled: !a.enabled } : a)))
  }

  const handleRunNow = (id: string): void => {
    setRunningId(id)
    setTimeout(() => {
      setAutomations((prev) => prev.map((a) => (a.id === id ? { ...a, lastRun: 'Just now' } : a)))
      setRunningId(null)
    }, 650)
  }

  return (
    <div className="auto-view">
      <div className="auto-container">
        <header className="auto-header">
          <div>
            <h2>Automations</h2>
            <p>
              Automate repetitive IDE workflows with local agents, git hooks, and scheduled tasks.
            </p>
          </div>
          <button
            type="button"
            className="auto-new-btn"
            onClick={() => {
              const nextNum = automations.length + 1
              setAutomations((prev) => [
                {
                  id: `auto-custom-${Date.now()}`,
                  name: `Custom IDE Workflow #${nextNum}`,
                  description: 'Runs a custom AI agent check on your active workspace files.',
                  trigger: 'Manual Trigger',
                  lastRun: 'Never',
                  enabled: true
                },
                ...prev
              ])
            }}
          >
            + New Automation
          </button>
        </header>

        {/* Search Bar */}
        <div className="auto-search-box">
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" className="auto-search-icon">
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
            placeholder="Search automations, triggers, or hooks..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>

        {/* Automations List */}
        <div className="auto-list">
          {filteredAutomations.length === 0 ? (
            <div className="auto-empty">No automations match &quot;{searchQuery}&quot;</div>
          ) : (
            filteredAutomations.map((item) => (
              <div key={item.id} className="auto-card">
                <div className="auto-card__main">
                  <div className="auto-card__top">
                    <span className="auto-card__title">{item.name}</span>
                    <span className="auto-trigger-pill">{item.trigger}</span>
                  </div>
                  <p className="auto-card__desc">{item.description}</p>
                  <span className="auto-card__meta">Last run: {item.lastRun}</span>
                </div>

                <div className="auto-card__actions">
                  <button
                    type="button"
                    className="auto-run-btn"
                    disabled={runningId === item.id}
                    onClick={() => handleRunNow(item.id)}
                  >
                    {runningId === item.id ? 'Running...' : 'Run'}
                  </button>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={item.enabled}
                    className={`auto-switch ${item.enabled ? 'is-on' : ''}`}
                    onClick={() => toggleAutomation(item.id)}
                  >
                    <span className="auto-switch__thumb" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  )
}

export default AutomationsView
