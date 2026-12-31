import React, { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { updateSettings, type AppSettings } from '../../lib/appearance'
import { useSettings } from '../../lib/appBehavior'
import { REGISTRY } from './registry'

const ICONS: Record<string, string> = {
  gear: 'M8 10.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4ZM6.9 2.2h2.2l.4 1.6 1.1.6 1.6-.5 1.1 1.9-1.2 1.1v1.3l1.2 1.1-1.1 1.9-1.6-.5-1.1.6-.4 1.6H6.9l-.4-1.6-1.1-.6-1.6.5-1.1-1.9 1.2-1.1V6.9L2.7 5.8l1.1-1.9 1.6.5 1.1-.6.4-1.6Z',
  palette: 'M8 2a6 6 0 1 0 0 12c.9 0 1.3-.6 1.3-1.2 0-.9-.8-1.1-.8-1.9 0-.6.5-1 1.1-1H11A3 3 0 0 0 14 7c0-2.8-2.7-5-6-5ZM5 8h.01M6.5 5.2h.01M9.8 5h.01',
  chart: 'M3 13.5h10M4.5 11V8M8 11V4M11.5 11V6.5',
  agent: 'M3 3l10 4-4.3 1.7L7 13 3 3Z',
  cube: 'M8 1.8 13.5 5v6L8 14.2 2.5 11V5L8 1.8Zm0 6.2 5.5-3M8 8 2.5 5M8 8v6.2',
  mic: 'M8 2a2 2 0 0 0-2 2v3.5a2 2 0 0 0 4 0V4a2 2 0 0 0-2-2ZM4 7.5a4 4 0 0 0 8 0M8 11.5V14',
  branch: 'M5 5v6M5 5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Zm0 9a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Zm6-7.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Zm0 0c0 3-6 2-6 4.5',
  sliders: 'M2.5 5h6M12 5h1.5M2.5 11H4M7.5 11h6M10.2 6.7a1.7 1.7 0 1 0 0-3.4 1.7 1.7 0 0 0 0 3.4Zm-4.4 6a1.7 1.7 0 1 0 0-3.4 1.7 1.7 0 0 0 0 3.4Z',
  globe: 'M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12ZM2 8h12M8 2c1.8 1.7 2.6 3.7 2.6 6S9.8 12.3 8 14C6.2 12.3 5.4 10.3 5.4 8S6.2 3.7 8 2Z',
  code: 'M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5',
  flask: 'M6.5 2h3M7 2v4L3.3 12.4A1 1 0 0 0 4.2 14h7.6a1 1 0 0 0 .9-1.6L9 6V2M5 10h6',
  keyboard: 'M2 4h12v8H2V4Zm2.5 2.5h.01M7 6.5h.01M9.5 6.5h.01M11.5 6.5h.01M5.5 9.5h5',
  book: 'M3 3.5A1.5 1.5 0 0 1 4.5 2H13v10H4.5A1.5 1.5 0 0 0 3 13.5v-10Zm0 10A1.5 1.5 0 0 1 4.5 12M6 5h4',
  external: 'M6 4h6v6M12 4l-7.5 7.5',
  back: 'M13 8H3M7 4 3 8l4 4',
  search: 'M7 11.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9Zm3.3-1.2L13.5 13.5',
  down: 'm4.5 6.5 3.5 3.5 3.5-3.5',
  right: 'm6.5 4.5 3.5 3.5-3.5 3.5',
  check: 'm3.5 8.5 3 3 6-7',
  close: 'm4.5 4.5 7 7m0-7-7 7',
  plus: 'M8 3.5v9M3.5 8h9',
  minus: 'M3.5 8h9',
  play: 'M5 3.5v9l7-4.5-7-4.5Z',
  stop: 'M4.5 4.5h7v7h-7z',
  trash: 'M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5',
  edit: 'M10.5 3 13 5.5 6 12.5 3 13l.5-3L10.5 3Z',
  refresh: 'M13 8a5 5 0 1 1-1.5-3.5M13 2.5v3h-3',
  copy: 'M6 6h7v7H6V6Zm4-3H3v7'
}

export function Icon({ name, size = 15 }: { name: string; size?: number }): React.ReactElement {
  return (
    <svg
      className="vs-icon"
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.25"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={ICONS[name] ?? ''} />
    </svg>
  )
}

export const ToastContext = createContext<(text: string, error?: boolean) => void>(() => undefined)
export const useToast = (): ((text: string, error?: boolean) => void) => useContext(ToastContext)

export const NEEDS_APP = 'This needs the VOXDEV desktop app.'

export function Section({
  id,
  title,
  description,
  action,
  bare,
  children
}: {
  id?: string
  title?: string
  description?: React.ReactNode
  action?: React.ReactNode
  bare?: boolean
  children?: React.ReactNode
}): React.ReactElement {
  const heading = title ?? (id ? REGISTRY[id]?.label : '')
  return (
    <section className="vs-section" data-setting={id}>
      {(heading || action) && (
        <div className="vs-section__head">
          <div>
            {heading && <h2 className="vs-section__title">{heading}</h2>}
            {description && <div className="vs-section__desc">{description}</div>}
          </div>
          {action}
        </div>
      )}
      {bare ? children : <div className="vs-card">{children}</div>}
    </section>
  )
}

const LabelContext = createContext('')

export function Row({
  id,
  label,
  description,
  stack,
  below,
  disabled,
  children
}: {
  id?: string
  label?: string
  description?: React.ReactNode
  stack?: boolean
  below?: React.ReactNode
  disabled?: boolean
  children?: React.ReactNode
}): React.ReactElement {
  const entry = id ? REGISTRY[id] : undefined
  const title = label ?? entry?.label ?? ''
  const desc = description ?? entry?.description
  return (
    <div className={`vs-row${stack ? ' vs-row--stack' : ''}${disabled ? ' is-disabled' : ''}`} data-setting={id}>
      <LabelContext.Provider value={title}>
        <div className="vs-row__main">
          <div className="vs-row__text">
            <div className="vs-row__label">{title}</div>
            {desc && <div className="vs-row__desc">{desc}</div>}
          </div>
          {children && <div className="vs-row__control">{children}</div>}
        </div>
        {below && <div className="vs-row__below">{below}</div>}
      </LabelContext.Provider>
    </div>
  )
}

export function Button({
  children,
  onClick,
  disabled,
  kind,
  title
}: {
  children: React.ReactNode
  onClick?: () => void
  disabled?: boolean
  kind?: 'primary' | 'danger' | 'ghost'
  title?: string
}): React.ReactElement {
  return (
    <button type="button" className={`vs-btn${kind ? ` vs-btn--${kind}` : ''}`} onClick={onClick} disabled={disabled} title={title}>
      {children}
    </button>
  )
}

export function IconButton({
  icon,
  label,
  onClick,
  disabled
}: {
  icon: string
  label: string
  onClick: () => void
  disabled?: boolean
}): React.ReactElement {
  return (
    <button type="button" className="vs-icon-btn" aria-label={label} title={label} onClick={onClick} disabled={disabled}>
      <Icon name={icon} size={14} />
    </button>
  )
}

export function Toggle({
  checked,
  onChange,
  label,
  disabled
}: {
  checked: boolean
  onChange: (value: boolean) => void
  label?: string
  disabled?: boolean
}): React.ReactElement {
  const context = useContext(LabelContext)
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label ?? context}
      className={`vs-toggle${checked ? ' is-on' : ''}`}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    >
      <span />
    </button>
  )
}

type KeysOf<T> = { [K in keyof AppSettings]: AppSettings[K] extends T ? K : never }[keyof AppSettings]

export function ToggleRow({
  id,
  pref,
  disabled,
  description
}: {
  id: string
  pref: KeysOf<boolean>
  disabled?: boolean
  description?: React.ReactNode
}): React.ReactElement {
  const settings = useSettings()
  return (
    <Row id={id} disabled={disabled} description={description}>
      <Toggle checked={settings[pref]} disabled={disabled} onChange={(value) => updateSettings({ [pref]: value })} />
    </Row>
  )
}

export type Option<T extends string | number = string> = { id: T; label: string; hint?: string }

export function Select<T extends string | number>({
  value,
  options,
  onChange,
  label,
  disabled,
  placeholder
}: {
  value: T
  options: readonly Option<T>[]
  onChange: (value: T) => void
  label?: string
  disabled?: boolean
  placeholder?: string
}): React.ReactElement {
  const context = useContext(LabelContext)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const [pos, setPos] = useState<React.CSSProperties>({})
  const btnRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const selected = options.findIndex((option) => option.id === value)

  const show = (): void => {
    setActive(Math.max(0, selected))
    setPos({ opacity: 0, top: 0, left: 0 })
    setOpen(true)
  }
  const close = (focus = true): void => {
    setOpen(false)
    if (focus) btnRef.current?.focus()
  }
  const pick = (index: number): void => {
    const option = options[index]
    close()
    if (option) onChange(option.id)
  }

  useLayoutEffect(() => {
    if (!open || !btnRef.current || !menuRef.current) return
    const rect = btnRef.current.getBoundingClientRect()
    const menu = menuRef.current.getBoundingClientRect()
    const width = Math.max(menu.width, rect.width)
    const below = rect.bottom + 4 + menu.height <= window.innerHeight - 8
    setPos({
      minWidth: rect.width,
      top: below ? rect.bottom + 4 : Math.max(8, rect.top - 4 - menu.height),
      left: Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8))
    })
  }, [open])

  useEffect(() => {
    if (!open) return
    menuRef.current?.focus({ preventScroll: true })
    const onDown = (event: MouseEvent): void => {
      const target = event.target as Node
      if (!menuRef.current?.contains(target) && !btnRef.current?.contains(target)) setOpen(false)
    }
    // Only scrolling that moves this control closes the menu.
    const onScroll = (event: Event): void => {
      if (btnRef.current && (event.target as Node).contains?.(btnRef.current)) setOpen(false)
    }
    const onResize = (): void => setOpen(false)
    window.addEventListener('mousedown', onDown, true)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onResize)
    window.addEventListener('blur', onResize)
    return () => {
      window.removeEventListener('mousedown', onDown, true)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onResize)
      window.removeEventListener('blur', onResize)
    }
  }, [open])

  useEffect(() => {
    if (open) menuRef.current?.children[active]?.scrollIntoView({ block: 'nearest' })
  }, [open, active])

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className="vs-select"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${label ?? context}: ${options[selected]?.label ?? placeholder ?? ''}`}
        disabled={disabled}
        onClick={() => (open ? close() : show())}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            show()
          }
        }}
      >
        <span>{options[selected]?.label ?? placeholder ?? String(value)}</span>
        <Icon name="down" size={12} />
      </button>
      {open &&
        createPortal(
          <div
            ref={menuRef}
            className="vs-menu"
            role="listbox"
            tabIndex={-1}
            aria-label={label ?? context}
            style={pos}
            onKeyDown={(event) => {
              event.stopPropagation()
              if (event.key === 'Escape' || event.key === 'Tab') {
                event.preventDefault()
                close()
              } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault()
                const step = event.key === 'ArrowDown' ? 1 : -1
                setActive((index) => (index + step + options.length) % options.length)
              } else if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                pick(active)
              } else if (event.key.length === 1) {
                const hit = options.findIndex((option) => option.label.toLowerCase().startsWith(event.key.toLowerCase()))
                if (hit >= 0) setActive(hit)
              }
            }}
          >
            {options.map((option, index) => (
              <div
                key={String(option.id)}
                role="option"
                aria-selected={index === selected}
                className={`vs-menu__item${index === active ? ' is-active' : ''}`}
                onMouseMove={() => setActive(index)}
                onClick={() => pick(index)}
              >
                <div className="vs-menu__text">
                  <div>{option.label}</div>
                  {option.hint && <div className="vs-menu__hint">{option.hint}</div>}
                </div>
                <span className="vs-menu__check">{index === selected && <Icon name="check" size={13} />}</span>
              </div>
            ))}
          </div>,
          document.body
        )}
    </>
  )
}

export function SelectRow<K extends KeysOf<string | number>>({
  id,
  pref,
  options,
  disabled,
  description
}: {
  id: string
  pref: K
  options: readonly Option<AppSettings[K] & (string | number)>[]
  disabled?: boolean
  description?: React.ReactNode
}): React.ReactElement {
  const settings = useSettings()
  return (
    <Row id={id} disabled={disabled} description={description}>
      <Select
        value={settings[pref] as AppSettings[K] & (string | number)}
        options={options}
        disabled={disabled}
        onChange={(value) => updateSettings({ [pref]: value })}
      />
    </Row>
  )
}

export function Stepper({
  value,
  min,
  max,
  step = 1,
  onChange,
  unit
}: {
  value: number
  min: number
  max: number
  step?: number
  onChange: (value: number) => void
  unit?: string
}): React.ReactElement {
  const label = useContext(LabelContext)
  const [draft, setDraft] = useState<string | null>(null)
  const commit = (): void => {
    if (draft === null) return
    const next = Number(draft)
    setDraft(null)
    if (draft.trim() && Number.isFinite(next)) onChange(Math.min(max, Math.max(min, Math.round(next))))
  }
  return (
    <div className="vs-stepper">
      <button type="button" aria-label={`Decrease ${label}`} disabled={value <= min} onClick={() => onChange(Math.max(min, value - step))}>
        <Icon name="minus" size={12} />
      </button>
      <input
        aria-label={label}
        inputMode="numeric"
        value={draft ?? String(value)}
        onChange={(event) => setDraft(event.target.value.replace(/[^\d]/g, ''))}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur()
          else if (event.key === 'Escape') {
            event.stopPropagation()
            setDraft(null)
          } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault()
            setDraft(null)
            onChange(Math.min(max, Math.max(min, value + (event.key === 'ArrowUp' ? step : -step))))
          }
        }}
      />
      {unit && <span className="vs-stepper__unit">{unit}</span>}
      <button type="button" aria-label={`Increase ${label}`} disabled={value >= max} onClick={() => onChange(Math.min(max, value + step))}>
        <Icon name="plus" size={12} />
      </button>
    </div>
  )
}

export function Slider({
  value,
  min,
  max,
  step = 1,
  onChange,
  format,
  track
}: {
  value: number
  min: number
  max: number
  step?: number
  onChange: (value: number) => void
  format: (value: number) => string
  track?: string
}): React.ReactElement {
  const label = useContext(LabelContext)
  const fill = ((value - min) / (max - min)) * 100
  return (
    <div className="vs-slider">
      <input
        type="range"
        aria-label={label}
        aria-valuetext={format(value)}
        min={min}
        max={max}
        step={step}
        value={value}
        style={{
          background:
            track ?? `linear-gradient(90deg, var(--vs-accent) ${fill}%, var(--vs-track) ${fill}%)`
        }}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      <output>{format(value)}</output>
    </div>
  )
}

export function TextField({
  value,
  onCommit,
  placeholder,
  clean,
  width
}: {
  value: string
  onCommit: (value: string) => void
  placeholder?: string
  clean?: (value: string) => string
  width?: number
}): React.ReactElement {
  const label = useContext(LabelContext)
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <input
      className="vs-input"
      style={width ? { width } : undefined}
      aria-label={label}
      spellCheck={false}
      value={draft ?? value}
      placeholder={placeholder}
      onChange={(event) => {
        const next = clean ? clean(event.target.value) : event.target.value
        setDraft(next)
        onCommit(next)
      }}
      onBlur={() => setDraft(null)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur()
      }}
    />
  )
}

export function ListEditor({
  items,
  onChange,
  placeholder,
  empty = 'Nothing added yet'
}: {
  items: string[]
  onChange: (items: string[]) => void
  placeholder: string
  empty?: string
}): React.ReactElement {
  const label = useContext(LabelContext)
  const [draft, setDraft] = useState('')
  const add = (): void => {
    const next = draft
      .split(/[,\n]/)
      .map((part) => part.trim())
      .filter(Boolean)
    if (!next.length) return
    onChange([...items, ...next])
    setDraft('')
  }
  return (
    <div className="vs-list">
      <div className="vs-chips">
        {items.length === 0 && <span className="vs-muted">{empty}</span>}
        {items.map((item) => (
          <span key={item} className="vs-chip">
            <span className="vs-chip__text">{item}</span>
            <button type="button" aria-label={`Remove ${item}`} onClick={() => onChange(items.filter((other) => other !== item))}>
              <Icon name="close" size={11} />
            </button>
          </span>
        ))}
      </div>
      <div className="vs-inline">
        <input
          className="vs-input vs-input--grow"
          aria-label={`Add to ${label}`}
          spellCheck={false}
          value={draft}
          placeholder={placeholder}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') add()
          }}
        />
        <Button onClick={add} disabled={!draft.trim()}>
          Add
        </Button>
      </div>
    </div>
  )
}

export function ListRow({
  id,
  pref,
  placeholder,
  empty
}: {
  id: string
  pref: KeysOf<string[]>
  placeholder: string
  empty?: string
}): React.ReactElement {
  const settings = useSettings()
  return (
    <Row
      id={id}
      below={<ListEditor items={settings[pref]} placeholder={placeholder} empty={empty} onChange={(items) => updateSettings({ [pref]: items })} />}
    />
  )
}

export function SecretField({
  saved,
  placeholder,
  onSave,
  onClear
}: {
  saved: boolean
  placeholder: string
  onSave: (key: string) => Promise<boolean>
  onClear: () => void
}): React.ReactElement {
  const label = useContext(LabelContext)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState(false)
  const save = async (): Promise<void> => {
    if (!draft.trim() || busy) return
    setBusy(true)
    try {
      if (await onSave(draft.trim())) {
        setDraft('')
        setEditing(false)
      }
    } finally {
      setBusy(false)
    }
  }
  if (saved && !editing) {
    return (
      <div className="vs-inline">
        <span className="vs-badge vs-badge--ok">Saved</span>
        <span className="vs-muted vs-grow">••••••••••••</span>
        <Button onClick={() => setEditing(true)}>Replace</Button>
        <Button kind="danger" onClick={onClear}>
          Remove
        </Button>
      </div>
    )
  }
  return (
    <div className="vs-inline">
      <input
        className="vs-input vs-input--grow"
        type="password"
        autoComplete="off"
        spellCheck={false}
        aria-label={label}
        placeholder={placeholder}
        value={draft}
        autoFocus={editing}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') void save()
        }}
      />
      <Button kind="primary" disabled={!draft.trim() || busy} onClick={() => void save()}>
        {busy ? 'Saving…' : 'Save'}
      </Button>
      {editing && (
        <Button
          onClick={() => {
            setEditing(false)
            setDraft('')
          }}
        >
          Cancel
        </Button>
      )}
    </div>
  )
}
