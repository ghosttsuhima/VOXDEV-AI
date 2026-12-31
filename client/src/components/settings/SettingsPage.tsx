import React, { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { displayEmail, displayName, keyboardCaptured, OPEN_SETTINGS_EVENT, openDocs, readAccount, settingsApi, useSettings, type AccountInfo, type ShortcutScope } from '../../lib/appBehavior'
import { AgentsTab, ModelsTab, UsageTab, VoiceTab } from './AgentTabs'
import { AppearanceTab, EditorTab, GeneralTab, ShortcutsTab, type TabProps } from './BasicTabs'
import { Icon, ToastContext } from './controls'
import { isTab, searchSettings, tabLabel, TABS, type SearchHit, type SettingsTab } from './registry'
import { BetaTab, CodeTab, CustomizeTab, GitTab, NetworkTab } from './ToolTabs'
import './settings.css'

export type SettingsTarget = { tab?: SettingsTab; setting?: string; seq: number }

const PAGES: Record<SettingsTab, (props: TabProps) => React.ReactElement> = {
  general: GeneralTab,
  appearance: AppearanceTab,
  'plan-usage': UsageTab,
  chat: AgentsTab,
  models: ModelsTab,
  voice: VoiceTab,
  'git-prs': GitTab,
  customize: CustomizeTab,
  browser: NetworkTab,
  indexing: CodeTab,
  beta: BetaTab,
  editor: EditorTab,
  shortcuts: ShortcutsTab
}

/** Conditional rows fall back to the setting that reveals them. */
const FALLBACK: Record<string, string> = {
  'command-allowlist': 'run-mode',
  'read-allowlist': 'read-access',
  'fetch-allowlist': 'web-fetch',
  'submit-keywords': 'voice-chat'
}

/** Open state for a window's settings page, including requests from the tray and chat. */
export function useSettingsNav(): {
  open: boolean
  target: SettingsTarget
  show: (tab?: string, setting?: string) => void
  hide: () => void
} {
  const [open, setOpen] = useState(false)
  const [target, setTarget] = useState<SettingsTarget>({ seq: 0 })
  const show = useCallback((tab?: string, setting?: string) => {
    setTarget((prev) => ({ tab: isTab(tab) ? tab : undefined, setting, seq: prev.seq + 1 }))
    setOpen(true)
  }, [])
  const hide = useCallback(() => setOpen(false), [])
  useEffect(() => {
    const onOpen = (event: Event): void => {
      const detail = (event as CustomEvent<{ tab?: string; setting?: string }>).detail
      show(detail?.tab, detail?.setting)
    }
    window.addEventListener(OPEN_SETTINGS_EVENT, onOpen)
    const off = settingsApi()?.onOpenSettings((payload) => show(payload?.tab))
    return () => {
      window.removeEventListener(OPEN_SETTINGS_EVENT, onOpen)
      off?.()
    }
  }, [show])
  return { open, target, show, hide }
}

export function SettingsPage({
  scope,
  target,
  account,
  root,
  onClose,
  onSignOut,
  onOpenFile
}: {
  scope: ShortcutScope
  target: SettingsTarget
  account?: AccountInfo
  root?: string
  onClose: () => void
  onSignOut?: () => void
  onOpenFile?: (path: string) => void
}): React.ReactElement {
  const settings = useSettings()
  const [tab, setTab] = useState<SettingsTab>(target.tab ?? 'general')
  const [focus, setFocus] = useState<{ id: string; seq: number } | null>(target.setting ? { id: target.setting, seq: 0 } : null)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const [compact, setCompact] = useState(false)
  const [searching, setSearching] = useState(false)
  const [toastState, setToastState] = useState<{ text: string; error: boolean } | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const toastTimer = useRef<number | undefined>(undefined)
  const user = account ?? readAccount()
  const hits = useMemo(() => searchSettings(query), [query])
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  const toast = useCallback((text: string, error = false) => {
    window.clearTimeout(toastTimer.current)
    setToastState({ text, error })
    toastTimer.current = window.setTimeout(() => setToastState(null), error ? 4200 : 2400)
  }, [])
  useEffect(() => () => window.clearTimeout(toastTimer.current), [])

  const go = useCallback((next: SettingsTab, setting?: string) => {
    setTab(next)
    setQuery('')
    setSearching(false)
    setFocus((prev) => (setting ? { id: setting, seq: (prev?.seq ?? 0) + 1 } : null))
    if (scrollRef.current) scrollRef.current.scrollTop = 0
  }, [])

  useEffect(() => {
    if (target.tab) go(target.tab, target.setting)
  }, [target, go])

  useEffect(() => {
    if (!focus) return
    let row: HTMLElement | null = null
    let tries = 0
    let timer = 0
    const find = (): void => {
      const page = scrollRef.current
      if (!page) return
      row = page.querySelector<HTMLElement>(`[data-setting="${focus.id}"]`)
      if (!row && FALLBACK[focus.id]) row = page.querySelector<HTMLElement>(`[data-setting="${FALLBACK[focus.id]}"]`)
      if (!row) {
        if (tries++ < 5) timer = window.setTimeout(find, 80)
        return
      }
      const collapsed = row.querySelector<HTMLElement>(':scope > .vs-collapse[aria-expanded="false"]')
      collapsed?.click()
      timer = window.setTimeout(() => {
        if (!row) return
        const top = row.getBoundingClientRect().top - page.getBoundingClientRect().top + page.scrollTop
        page.scrollTo({ top: Math.max(0, top - page.clientHeight / 3) })
        row.classList.add('is-highlighted')
        timer = window.setTimeout(() => row?.classList.remove('is-highlighted'), 1600)
      }, collapsed ? 30 : 0)
    }
    find()
    return () => {
      window.clearTimeout(timer)
      row?.classList.remove('is-highlighted')
    }
  }, [focus])

  useEffect(() => {
    const el = rootRef.current
    if (!el) return
    el.focus({ preventScroll: true })
    const observer = new ResizeObserver(([entry]) => setCompact(entry.contentRect.width <= 710))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (keyboardCaptured()) return
      const el = event.target as HTMLElement | null
      if (rootRef.current?.closest('[hidden]')) return
      const inside = !!el && (el === document.body || !!rootRef.current?.contains(el))
      if (!inside) return
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'f') {
        event.preventDefault()
        setSearching(true)
        requestAnimationFrame(() => {
          searchRef.current?.focus()
          searchRef.current?.select()
        })
      } else if (event.key === 'Escape') {
        if (el === searchRef.current) {
          searchRef.current?.blur()
          rootRef.current?.focus({ preventScroll: true })
        } else if (el?.matches?.('input:not([type=range]):not([type=color]), textarea')) {
          el.blur()
          rootRef.current?.focus({ preventScroll: true })
        } else if (scope === 'home') closeRef.current()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [scope])

  useEffect(() => {
    if (searching) searchRef.current?.focus()
  }, [searching])

  const choose = (hit: SearchHit | undefined): void => {
    if (!hit) return
    go(hit.tab, hit.id || undefined)
    rootRef.current?.focus({ preventScroll: true })
  }

  const Page = PAGES[tab]
  const nested = TABS.find((item) => item.id === tab)?.hidden
  const railOnly = compact && !searching
  const label = user ? displayEmail(user.email, settings.hideEmail) || displayName(user, settings.hideEmail) : 'VOXDEV'

  return (
    <ToastContext.Provider value={toast}>
      <div ref={rootRef} className={`vs-root vs-root--${scope}${railOnly ? ' is-compact' : ''}`} tabIndex={-1} role="region" aria-label="Settings">
        <aside className={`vs-nav${compact && searching ? ' is-floating' : ''}`}>
          {scope === 'home' && (
            <button type="button" className="vs-nav__item vs-nav__back" title="Back" onClick={onClose}>
              <Icon name="back" />
              <span>Back</span>
            </button>
          )}
          <button type="button" className="vs-account" title={label} onClick={() => go('general', 'account')}>
            <span className="vs-avatar">{(user?.name || user?.email || 'V').charAt(0).toUpperCase()}</span>
            <span className="vs-account__text">
              <span className="vs-account__email">{label}</span>
              <span className="vs-account__plan">Personal</span>
            </span>
          </button>

          {railOnly ? (
            <button type="button" className="vs-nav__item" title="Search settings Ctrl+F" aria-label="Search settings" onClick={() => setSearching(true)}>
              <Icon name="search" />
            </button>
          ) : (
            <div className="vs-search">
              <input
                ref={searchRef}
                role="combobox"
                aria-expanded={!!query.trim()}
                aria-controls="vs-results"
                aria-label="Search settings"
                placeholder="Search settings Ctrl+F"
                spellCheck={false}
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value)
                  setActive(0)
                }}
                onBlur={() => {
                  if (!query.trim()) setSearching(false)
                }}
                onKeyDown={(event) => {
                  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                    event.preventDefault()
                    if (!hits.length) return
                    setActive((index) => (index + (event.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length)
                  } else if (event.key === 'Enter') {
                    event.preventDefault()
                    choose(hits[active])
                  }
                }}
              />
            </div>
          )}

          <nav className="vs-nav__list" aria-label="Settings sections">
            {query.trim() && !railOnly ? (
              <div id="vs-results" role="listbox" aria-label="Search results">
                {!hits.length && <div className="vs-nav__empty">No results found.</div>}
                {hits.map((hit, index) => (
                  <button
                    key={`${hit.tab}:${hit.id}`}
                    type="button"
                    role="option"
                    aria-selected={index === active}
                    className={`vs-hit${index === active ? ' is-active' : ''}`}
                    onMouseMove={() => setActive(index)}
                    onClick={() => choose(hit)}
                  >
                    <span className="vs-hit__label">{hit.label}</span>
                    <span className="vs-hit__tab">{hit.id ? tabLabel(hit.tab) : 'Page'}</span>
                  </button>
                ))}
              </div>
            ) : (
              TABS.filter((item) => !item.hidden).map((item, index, list) => {
                const current = item.id === tab || (nested && item.id === 'general')
                return (
                  <Fragment key={item.id}>
                    {index > 0 && list[index - 1].group !== item.group && <div className="vs-nav__gap" />}
                    <button
                      type="button"
                      className={`vs-nav__item${current ? ' is-active' : ''}`}
                      aria-current={current ? 'page' : undefined}
                      title={railOnly ? item.label : undefined}
                      onClick={() => go(item.id)}
                    >
                      <Icon name={item.icon} />
                      <span>{item.label}</span>
                    </button>
                  </Fragment>
                )
              })
            )}
          </nav>

          <div className="vs-nav__foot">
            <button type="button" className="vs-nav__item" title={railOnly ? 'Docs' : undefined} onClick={openDocs}>
              <Icon name="book" />
              <span>Docs</span>
              <span className="vs-nav__ext">
                <Icon name="external" size={12} />
              </span>
            </button>
          </div>
        </aside>
        {compact && searching && <div className="vs-nav-spacer" />}

        <div ref={scrollRef} className="vs-scroll">
          <div className="vs-content">
            {nested && (
              <button type="button" className="vs-crumb" onClick={() => go('general')}>
                <Icon name="back" size={13} /> General
              </button>
            )}
            <h1 className="vs-title">{tabLabel(tab)}</h1>
            <Page key={tab} scope={scope} root={root} account={user} go={go} onSignOut={onSignOut} onOpenFile={onOpenFile} />
          </div>
        </div>
        {toastState &&
          createPortal(
            <div className={`vs-toast${toastState.error ? ' is-error' : ''}`} role="status">
              {toastState.text}
            </div>,
            document.body
          )}
      </div>
    </ToastContext.Provider>
  )
}
