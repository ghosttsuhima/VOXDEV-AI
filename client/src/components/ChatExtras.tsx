import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type {
  GitInfo,
  ToolApprovalDecision,
  ToolApprovalRequest,
  ToolCallTrace,
  ToolDensity,
  UsageStats
} from '../../../shared/appPrefs'
import { getSettings, updateSettings } from '../lib/appearance'
import {
  CONFIRM_EVENT,
  readUsage,
  reportAttention,
  requestSettings,
  settingsApi,
  shortcutFor,
  USAGE_EVENT,
  useSettings,
  type ConfirmRequest
} from '../lib/appBehavior'
import type { QueuedMessage } from '../hooks/useChatQueue'
import './ChatExtras.css'

/* ---------- tool calls ---------- */

const TOOL_LABELS: Record<string, [string, string, string]> = {
  list_files: ['Listed', 'Listed', 'folder'],
  read_file: ['Read', 'Read', 'file'],
  search_files: ['Searched', 'Searched', 'time'],
  create_folder: ['Created folder', 'Created', 'folder'],
  write_file: ['Edited', 'Edited', 'file'],
  delete: ['Deleted', 'Deleted', 'item'],
  run_command: ['Ran', 'Ran', 'command'],
  web_search: ['Searched web for', 'Searched the web', 'time'],
  web_fetch: ['Fetched', 'Fetched', 'page']
}

function toolLabel(name: string): string {
  return TOOL_LABELS[name]?.[0] ?? name.replace(/_/g, ' ')
}

function groupLabel(name: string, count: number): string {
  const [, verb, noun] = TOOL_LABELS[name] ?? [name, name.replace(/_/g, ' '), 'time']
  return `${verb} ${count} ${noun}${count === 1 ? '' : 's'}`
}

function Chevron({ open }: { open: boolean }): React.ReactElement {
  return (
    <svg className={`vx-chevron${open ? ' is-open' : ''}`} width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
      <path d="M3.5 2l3 3-3 3" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  )
}

function ToolRow({ tool, expanded }: { tool: ToolCallTrace; expanded: boolean }): React.ReactElement {
  const [open, setOpen] = useState(expanded)
  useEffect(() => setOpen(expanded), [expanded])
  return (
    <div className={`vx-tool${tool.ok ? '' : ' is-failed'}`}>
      <button type="button" className="vx-tool__head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Chevron open={open} />
        <span className="vx-tool__name">{toolLabel(tool.name)}</span>
        <span className="vx-tool__target" title={tool.target}>
          {tool.target}
        </span>
        {!tool.ok && <span className="vx-tool__fail">Failed</span>}
      </button>
      {open && <pre className="vx-tool__out">{tool.output || '(no output)'}</pre>}
    </div>
  )
}

function ToolGroup({ name, tools }: { name: string; tools: ToolCallTrace[] }): React.ReactElement {
  const [open, setOpen] = useState(false)
  return (
    <div className="vx-tool">
      <button type="button" className="vx-tool__head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Chevron open={open} />
        <span className="vx-tool__name">{groupLabel(name, tools.length)}</span>
        {tools.some((tool) => !tool.ok) && <span className="vx-tool__fail">Some failed</span>}
      </button>
      {open && (
        <div className="vx-tool__group">
          {tools.map((tool, index) => (
            <ToolRow key={index} tool={tool} expanded={false} />
          ))}
        </div>
      )}
    </div>
  )
}

export function ToolTrace({ tools, density }: { tools?: ToolCallTrace[]; density?: ToolDensity }): React.ReactElement | null {
  const settings = useSettings()
  if (!tools?.length) return null
  const mode = density ?? settings.toolDensity
  if (mode === 'grouped') {
    const groups = new Map<string, ToolCallTrace[]>()
    for (const tool of tools) groups.set(tool.name, [...(groups.get(tool.name) ?? []), tool])
    return (
      <div className="vx-tools vx-scope">
        {[...groups].map(([name, list]) => (
          <ToolGroup key={name} name={name} tools={list} />
        ))}
      </div>
    )
  }
  return (
    <div className={`vx-tools vx-scope vx-tools--${mode}`}>
      {tools.map((tool, index) => (
        <ToolRow key={index} tool={tool} expanded={mode === 'detailed'} />
      ))}
    </div>
  )
}

/* ---------- diff ---------- */

export function DiffPreview({ diff, className = '' }: { diff: string; className?: string }): React.ReactElement {
  return (
    <pre className={`vx-diff vx-scope ${className}`}>
      {diff.split('\n').map((line, index) => (
        <span
          key={index}
          className={line.startsWith('+') ? 'vx-diff__add' : line.startsWith('-') ? 'vx-diff__del' : 'vx-diff__ctx'}
        >
          {line || ' '}
        </span>
      ))}
    </pre>
  )
}

/* ---------- live approvals ---------- */

export function ToolApprovals({
  onShow,
  slot
}: {
  onShow?: () => void
  /** Where to draw the cards. Leave undefined to draw them in place. */
  slot?: HTMLElement | null
}): React.ReactElement | null {
  const [requests, setRequests] = useState<ToolApprovalRequest[]>([])
  const onShowRef = useRef(onShow)
  onShowRef.current = onShow

  useEffect(() => {
    const api = settingsApi()
    if (!api) return
    const offAsk = api.onToolApproval((request) => {
      setRequests((list) => [...list.filter((item) => item.id !== request.id), request])
      reportAttention(request.title, request.detail)
      onShowRef.current?.()
    })
    const offDone = api.onToolApprovalDone(({ id }) => setRequests((list) => list.filter((item) => item.id !== id)))
    return () => {
      offAsk()
      offDone()
    }
  }, [])

  const answer = (request: ToolApprovalRequest, decision: ToolApprovalDecision): void => {
    setRequests((list) => list.filter((item) => item.id !== request.id))
    void settingsApi()?.answerToolApproval({ id: request.id, decision })
    if (decision === 'always' && request.remember) {
      const key = request.kind === 'fetch' ? 'fetchAllowlist' : 'commandAllowlist'
      updateSettings({ [key]: [...getSettings()[key], request.remember] })
    }
  }

  if (!requests.length || slot === null) return null
  const cards = (
    <div className="vx-approvals vx-scope">
      {requests.map((request) => (
        <div key={request.id} className="vx-approval" role="alertdialog" aria-label={request.title}>
          <div className="vx-approval__title">{request.title}</div>
          <pre className="vx-approval__detail">{request.detail}</pre>
          <div className="vx-approval__actions">
            <button type="button" className="vx-btn vx-btn--primary" onClick={() => answer(request, 'allow')}>
              {request.kind === 'command' ? 'Run' : 'Allow'}
            </button>
            {request.canAlwaysAllow && request.remember && (
              <button type="button" className="vx-btn" onClick={() => answer(request, 'always')}>
                Always allow {request.remember}
              </button>
            )}
            <button type="button" className="vx-btn" onClick={() => answer(request, 'deny')}>
              Skip
            </button>
          </div>
        </div>
      ))}
    </div>
  )
  return slot ? createPortal(cards, slot) : cards
}

/* ---------- queue ---------- */

export function QueueList({
  queue,
  paused,
  onSend,
  onRemove,
  onResume
}: {
  queue: QueuedMessage[]
  paused: boolean
  onSend: (id: string) => void
  onRemove: (id: string) => void
  onResume: () => void
}): React.ReactElement | null {
  if (!queue.length) return null
  return (
    <div className="vx-queue vx-scope" aria-label="Queued messages">
      <div className="vx-queue__head">
        <span>
          {queue.length} Queued{paused ? ' (paused)' : ''}
        </span>
        {paused && (
          <button type="button" className="vx-link" onClick={onResume}>
            Resume
          </button>
        )}
      </div>
      {queue.map((item) => (
        <div key={item.id} className="vx-queue__row">
          <span className="vx-queue__text" title={item.text}>
            {item.text}
          </span>
          <button type="button" className="vx-link" onClick={() => onSend(item.id)}>
            Send now
          </button>
          <button type="button" className="vx-x" aria-label="Remove queued message" onClick={() => onRemove(item.id)}>
            ×
          </button>
        </div>
      ))}
    </div>
  )
}

export function StopButton({ onStop }: { onStop: () => void }): React.ReactElement {
  return (
    <button type="button" className="vx-stop" title="Stop" aria-label="Stop agent" onClick={onStop}>
      <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
        <rect width="10" height="10" rx="2" fill="currentColor" />
      </svg>
    </button>
  )
}

export function SendButton({ onSend, disabled }: { onSend: () => void; disabled?: boolean }): React.ReactElement {
  return (
    <button type="button" className="vx-stop" title="Send" aria-label="Send message" disabled={disabled} onClick={onSend}>
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path d="M8 13V3M3.5 7.5 8 3l4.5 4.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  )
}

/* ---------- usage ---------- */

export function UsageSummaryBar(): React.ReactElement | null {
  const { usageSummary, monthlyLimit } = useSettings()
  const [usage, setUsage] = useState<UsageStats | null>(null)
  const wanted = usageSummary === 'always' || (usageSummary === 'auto' && monthlyLimit > 0)

  useEffect(() => {
    if (!wanted) return
    let live = true
    const load = (): void => {
      void readUsage().then((next) => live && setUsage(next))
    }
    load()
    window.addEventListener(USAGE_EVENT, load)
    window.addEventListener('focus', load)
    return () => {
      live = false
      window.removeEventListener(USAGE_EVENT, load)
      window.removeEventListener('focus', load)
    }
  }, [wanted])

  if (!wanted || !usage) return null
  const share = monthlyLimit > 0 ? Math.min(1, usage.requests / monthlyLimit) : 0
  if (usageSummary === 'auto' && share < 0.8) return null
  return (
    <div className="vx-usage vx-scope">
      <button type="button" onClick={() => requestSettings('plan-usage')}>
        {monthlyLimit > 0 ? (
          <>
            <span className="vx-usage__bar">
              <span style={{ width: `${share * 100}%` }} className={share >= 0.9 ? 'is-high' : ''} />
            </span>
            {usage.requests} of {monthlyLimit} requests used this month
          </>
        ) : (
          `${usage.requests} ${usage.requests === 1 ? 'request' : 'requests'} this month`
        )}
      </button>
    </div>
  )
}

/* ---------- tips ---------- */

export function RotatingTips({ scope }: { scope: 'home' | 'ide' }): React.ReactElement | null {
  const settings = useSettings()
  const tips = [
    `Press ${shortcutFor('settings', settings.shortcuts) || 'Ctrl+,'} to open Settings`,
    'Add rules in Settings > Customize to guide every reply',
    settings.ctrlEnterToSend ? 'Press Ctrl+Enter to send, Enter for a new line' : 'Press Shift+Enter for a new line',
    'Use + in the composer to switch to Plan, Debug, or Ask mode',
    'Type while Agent works to queue your next message',
    ...(settings.voiceChat && settings.wakeWord ? ['Say "Voxdev" to talk to your agent'] : []),
    scope === 'ide'
      ? `Press ${shortcutFor('ide-palette', settings.shortcuts) || 'Ctrl+Shift+P'} to open the command palette`
      : `Press ${shortcutFor('open-ide', settings.shortcuts) || 'Ctrl+Shift+N'} to open the IDE`
  ]
  const [index, setIndex] = useState(() => Math.floor(Math.random() * tips.length))
  useEffect(() => {
    if (!settings.showTips) return
    const timer = window.setInterval(() => setIndex((value) => value + 1), 8000)
    return () => window.clearInterval(timer)
  }, [settings.showTips])
  if (!settings.showTips) return null
  return (
    <div className="vx-tip vx-scope" key={index}>
      Tip: {tips[index % tips.length]}
    </div>
  )
}

/* ---------- source control side view ---------- */

export function SourceControlView({ root, onOpen }: { root: string; onOpen: (path: string) => void }): React.ReactElement {
  const [info, setInfo] = useState<GitInfo | null>(null)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let live = true
    void settingsApi()
      ?.gitInfo(root)
      .then((next) => live && setInfo(next))
    return () => {
      live = false
    }
  }, [root, tick])

  if (!settingsApi()) return <div className="iwp-section-row">Source control needs the desktop app.</div>
  if (!info) return <div className="iwp-section-row">Checking Git…</div>
  return (
    <div className="vx-scm vx-scope">
      <div className="vx-scm__head">
        <span>{!info.installed ? 'Git is not installed' : info.isRepo ? info.branch : 'Not a Git repository'}</span>
        <button type="button" className="vx-link" onClick={() => setTick(tick + 1)}>
          Refresh
        </button>
      </div>
      {info.isRepo && !info.changes.length && <div className="vx-scm__empty">No changes</div>}
      {info.changes.map((line) => {
        const status = line.slice(0, 2).trim()
        const file = line.slice(3).split(' -> ').pop()!.replace(/^"|"$/g, '')
        return (
          <button key={line} type="button" className="vx-scm__row" title={file} onClick={() => onOpen(`${info.root}/${file}`)}>
            <span className="vx-scm__file">{file}</span>
            <span className="vx-scm__status">{status === '??' ? 'U' : status}</span>
          </button>
        )
      })}
      <button type="button" className="vx-link vx-scm__link" onClick={() => requestSettings('git-prs')}>
        Source Control settings
      </button>
    </div>
  )
}

/* ---------- confirmation dialog ---------- */

export function ConfirmHost(): React.ReactElement | null {
  const [request, setRequest] = useState<ConfirmRequest | null>(null)
  const [skip, setSkip] = useState(false)
  const confirmRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const onConfirm = (event: Event): void => {
      event.preventDefault()
      const next = (event as CustomEvent<ConfirmRequest>).detail
      setSkip(false)
      setRequest((previous) => {
        previous?.resolve(false)
        return next
      })
    }
    window.addEventListener(CONFIRM_EVENT, onConfirm)
    return () => window.removeEventListener(CONFIRM_EVENT, onConfirm)
  }, [])

  const finish = (ok: boolean): void => {
    if (!request) return
    if (ok && skip && request.id) {
      updateSettings({ dismissedDialogs: [...getSettings().dismissedDialogs, request.id] })
    }
    delete document.documentElement.dataset.voxCapture
    setRequest(null)
    request.resolve(ok)
  }
  const finishRef = useRef(finish)
  finishRef.current = finish

  useEffect(() => {
    if (!request) return
    const before = document.activeElement as HTMLElement | null
    document.documentElement.dataset.voxCapture = 'on'
    confirmRef.current?.focus()
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopImmediatePropagation()
        finishRef.current(false)
      } else if (event.key === 'Tab') {
        const items = [...document.querySelectorAll<HTMLElement>('.vx-dialog button, .vx-dialog input')]
        const at = items.indexOf(document.activeElement as HTMLElement)
        event.preventDefault()
        items[(at + (event.shiftKey ? -1 : 1) + items.length) % items.length]?.focus()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      delete document.documentElement.dataset.voxCapture
      before?.focus?.()
    }
  }, [request])

  if (!request) return null
  return createPortal(
    <div className="vx-backdrop" onMouseDown={(event) => event.target === event.currentTarget && finish(false)}>
      <div className="vx-dialog" role="alertdialog" aria-modal="true" aria-labelledby="vx-dialog-title">
        <div id="vx-dialog-title" className="vx-dialog__title">
          {request.title}
        </div>
        <div className="vx-dialog__body">{request.body}</div>
        {request.id && (
          <label className="vx-dialog__skip">
            <input type="checkbox" checked={skip} onChange={(event) => setSkip(event.target.checked)} />
            Don’t ask again
          </label>
        )}
        <div className="vx-dialog__actions">
          <button type="button" className="vx-btn" onClick={() => finish(false)}>
            Cancel
          </button>
          <button
            ref={confirmRef}
            type="button"
            className={`vx-btn ${request.danger ? 'vx-btn--danger' : 'vx-btn--primary'}`}
            onClick={() => finish(true)}
          >
            {request.confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}
