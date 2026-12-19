import React, { useEffect, useRef, useState } from 'react'
import './ComposerAutoPicker.css'

export type AutoPickerAgent = {
  id: string
  name: string
  provider: string
  family?: string
  configured?: boolean
}

const WORKERS = [
  { id: 'match', label: 'Match' },
  { id: 'custom', label: 'Custom' },
  { id: 'new-auto', label: 'New workers use Auto' }
] as const

type Flyout = 'models' | 'worker' | null

export const ComposerAutoPicker: React.FC<{
  buttonClassName: string
  agents: AutoPickerAgent[]
  activeAgentId: string | null
  onPickAgent: (agent: AutoPickerAgent) => void
  onSelectAuto: () => void
  onAddKey?: () => void
}> = ({ buttonClassName, agents, activeAgentId, onPickAgent, onSelectAuto, onAddKey }) => {
  const rootRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [flyout, setFlyout] = useState<Flyout>(null)
  const [query, setQuery] = useState('')
  const [autoOn, setAutoOn] = useState(activeAgentId == null)
  const [workerId, setWorkerId] = useState<(typeof WORKERS)[number]['id']>('match')

  useEffect(() => {
    setAutoOn(activeAgentId == null)
  }, [activeAgentId])

  useEffect(() => {
    if (!open) return
    const onPointer = (event: MouseEvent): void => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false)
        setFlyout(null)
      }
    }
    document.addEventListener('mousedown', onPointer)
    return () => document.removeEventListener('mousedown', onPointer)
  }, [open])

  const moveListFocus = (key: string): void => {
    const list = listRef.current
    if (!list) return
    const items = Array.from(list.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
    if (items.length === 0) return
    const current = items.findIndex((item) => item === document.activeElement)
    let next = current
    if (key === 'ArrowDown') next = current < 0 ? 0 : Math.min(items.length - 1, current + 1)
    else if (key === 'ArrowUp') next = current < 0 ? items.length - 1 : Math.max(0, current - 1)
    else if (key === 'Home') next = 0
    else if (key === 'End') next = items.length - 1
    else return
    const target = items[next]
    target.focus()
    if (key === 'Home') list.scrollTop = 0
    else if (key === 'End') list.scrollTop = list.scrollHeight
    else target.scrollIntoView({ block: 'nearest' })
  }

  const needle = query.trim().toLowerCase()
  const shownAgents = agents.filter((agent) => {
    if (!needle) return true
    return `${agent.name} ${agent.family ?? ''}`.toLowerCase().includes(needle)
  })
  const workerLabel = WORKERS.find((item) => item.id === workerId)?.label ?? 'Match'
  const showAuto = !needle || 'auto'.includes(needle)
  const chosenAgent = agents.find((agent) => agent.id === activeAgentId)
  const modelLabel = autoOn ? 'Auto' : chosenAgent?.name || 'Auto'
  const chooseAuto = (): void => {
    setAutoOn(true)
    onSelectAuto()
    setOpen(false)
    setFlyout(null)
  }

  return (
    <div className="cauto" ref={rootRef}>
      <button
        type="button"
        className={buttonClassName}
        title="Auto"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => {
          setOpen((current) => !current)
          setFlyout(null)
        }}
      >
        <span>Auto</span>
        <svg width="10" height="10" viewBox="0 0 12 12" fill="none" aria-hidden="true">
          <path d="M3 4.5L6 7.5L9 4.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && (
        <div className="cauto-root" role="menu">
          <p className="cauto-note">Balanced quality and speed, recommended for most tasks</p>
          <button
            type="button"
            className={`cauto-row${flyout === 'models' ? ' is-open' : ''}`}
            onClick={() => setFlyout((current) => (current === 'models' ? null : 'models'))}
          >
            <span>Model</span>
            <span className="cauto-row__value">
              {modelLabel} <span aria-hidden="true">›</span>
            </span>
          </button>
          <button
            type="button"
            className={`cauto-row${flyout === 'worker' ? ' is-open' : ''}`}
            onClick={() => setFlyout((current) => (current === 'worker' ? null : 'worker'))}
          >
            <span>Worker Model</span>
            <span className="cauto-row__value">
              {workerLabel} <span aria-hidden="true">›</span>
            </span>
          </button>
          {flyout === 'worker' && (
            <div className="cauto-fly" role="menu" aria-label="Worker model">
              {WORKERS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`${workerId === item.id ? 'is-selected' : ''}${item.id === 'new-auto' ? ' cauto-split' : ''}`}
                  onClick={() => setWorkerId(item.id)}
                >
                  <span>{item.label}</span>
                  {workerId === item.id ? <span aria-hidden="true">✓</span> : null}
                </button>
              ))}
            </div>
          )}
          {flyout === 'models' && (
            <div className="cauto-fly cauto-fly--models" role="listbox" aria-label="Models">
              <label className="cauto-search">
                <span aria-hidden="true">⌕</span>
                <input
                  value={query}
                  placeholder="Search models"
                  onChange={(event) => setQuery(event.target.value)}
                />
              </label>
              <div
                ref={listRef}
                className="cauto-fly__list"
                tabIndex={0}
                onWheel={(event) => event.stopPropagation()}
                onKeyDown={(event) => {
                  if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Home' || event.key === 'End') {
                    event.preventDefault()
                    moveListFocus(event.key)
                  }
                }}
              >
                {showAuto ? (
                  <button
                    type="button"
                    role="option"
                    aria-pressed={autoOn}
                    className={autoOn ? 'is-selected' : ''}
                    onClick={chooseAuto}
                  >
                    <span className="cauto-agent__name">Auto</span>
                    <span className={`cauto-check${autoOn ? ' is-on' : ''}`} aria-hidden="true">
                      ✓
                    </span>
                  </button>
                ) : null}
                {showAuto && (shownAgents.length > 0 || agents.length === 0) ? <div className="cauto-rule" /> : null}
                {shownAgents.map((agent) => {
                  const selected = !autoOn && activeAgentId === agent.id
                  return (
                    <button
                      key={agent.id}
                      type="button"
                      role="option"
                      className={selected ? 'is-selected' : ''}
                      data-agent-id={agent.id}
                      data-agent-provider={agent.provider}
                      data-agent-label={agent.name}
                      data-agent-family={agent.family}
                      onClick={() => {
                        setAutoOn(false)
                        onPickAgent(agent)
                        setOpen(false)
                        setFlyout(null)
                      }}
                    >
                      <span className="cauto-agent__name">{agent.name}</span>
                      {agent.family ? <em className="cauto-family">{agent.family}</em> : null}
                      {agent.configured === false ? <em className="cauto-need">add key</em> : null}
                      {selected ? <span className="cauto-check is-on" aria-hidden="true">✓</span> : null}
                    </button>
                  )
                })}
                {agents.length === 0 && !needle ? (
                  <button type="button" disabled>
                    No agents yet
                  </button>
                ) : null}
                {onAddKey && !needle ? (
                  <button
                    type="button"
                    onClick={() => {
                      onAddKey()
                      setOpen(false)
                      setFlyout(null)
                    }}
                  >
                    Add API key
                  </button>
                ) : null}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
