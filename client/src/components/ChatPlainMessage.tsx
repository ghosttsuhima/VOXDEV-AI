import React, { createContext, useContext, useMemo, useState } from 'react'
import type { ToolCallTrace } from '../../../shared/appPrefs'
import { openExternal, useSettings } from '../lib/appBehavior'
import { ToolTrace } from './ChatExtras'
import { highlightChatCode } from './chatHighlight'
import './ChatPlainMessage.css'

type Segment =
  | { kind: 'text'; value: string }
  | { kind: 'code'; lang: string; value: string }

/** Split markdown-ish text so only fenced ``` code becomes blocks; everything else is plain text. */
export function splitChatSegments(raw: string): Segment[] {
  const text = String(raw ?? '')
  if (!text) return []
  const segments: Segment[] = []
  const fence = /```([^\n`]*)\n?([\s\S]*?)```/g
  let last = 0
  let match: RegExpExecArray | null
  while ((match = fence.exec(text)) !== null) {
    if (match.index > last) {
      segments.push({ kind: 'text', value: text.slice(last, match.index) })
    }
    segments.push({
      kind: 'code',
      lang: (match[1] || '').trim(),
      value: match[2].replace(/\n$/, '')
    })
    last = match.index + match[0].length
  }
  if (last < text.length) {
    segments.push({ kind: 'text', value: text.slice(last) })
  }
  return segments.length ? segments : [{ kind: 'text', value: text }]
}

const LinksContext = createContext(false)

function ChatLink({ href, children }: { href: string; children: React.ReactNode }): React.ReactElement {
  return (
    <a
      className="vox-chat-link"
      href={href}
      title={href}
      onClick={(event) => {
        event.preventDefault()
        openExternal(href)
      }}
    >
      {children}
    </a>
  )
}

function withLinks(text: string): React.ReactNode[] {
  const out: React.ReactNode[] = []
  const pattern = /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|https?:\/\/[^\s<>"'`\])]+/g
  let last = 0
  let match: RegExpExecArray | null
  while ((match = pattern.exec(text)) !== null) {
    const href = match[2] ?? match[0].replace(/[.,;:!?]+$/, '')
    const length = match[2] ? match[0].length : href.length
    out.push(text.slice(last, match.index))
    out.push(
      <ChatLink key={match.index} href={href}>
        {match[1] ?? href}
      </ChatLink>
    )
    last = match.index + length
  }
  out.push(text.slice(last))
  return out
}

function marks(text: string, links = false): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*)/g)
  return parts.map((part, index) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={index}>{part.slice(2, -2)}</strong>
    }
    return <React.Fragment key={index}>{links ? withLinks(part) : part}</React.Fragment>
  })
}

function tableRows(paragraph: string): string[][] | null {
  const lines = paragraph
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
  if (lines.length < 2 || !lines.every((line) => line.includes('|'))) return null
  const body = lines.filter((line) => !/^\|?\s*:?-{3,}[\s|:-]*$/.test(line))
  if (body.length < 2) return null
  return body.map((line) =>
    line
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map((cell) => cell.trim())
  )
}

function listItems(paragraph: string): { ordered: boolean; items: string[] } | null {
  const lines = paragraph
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
  if (lines.length === 0) return null
  if (lines.every((line) => /^[-*]\s+/.test(line))) {
    return { ordered: false, items: lines.map((line) => line.replace(/^[-*]\s+/, '')) }
  }
  if (lines.every((line) => /^\d+\.\s+/.test(line))) {
    return { ordered: true, items: lines.map((line) => line.replace(/^\d+\.\s+/, '')) }
  }
  return null
}

function TextBlock({ value }: { value: string }): React.ReactElement {
  const links = useContext(LinksContext)
  const inlineMarks = (text: string): React.ReactNode[] => marks(text, links)
  const paragraphs = value
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((part) => part.replace(/^\n+|\n+$/g, ''))
    .filter((part) => part.trim().length > 0)
  return (
    <div className="vox-chat-text">
      {paragraphs.map((paragraph, index) => {
        const heading = paragraph.match(/^#{1,3}\s+(.+)$/)
        if (heading && !paragraph.includes('\n')) {
          return (
            <h3 key={index} className="vox-chat-h">
              {inlineMarks(heading[1])}
            </h3>
          )
        }
        const rows = tableRows(paragraph)
        if (rows) {
          const [head, ...rest] = rows
          return (
            <table key={index} className="vox-chat-table">
              <thead>
                <tr>
                  {head.map((cell, cellIndex) => (
                    <th key={cellIndex}>{inlineMarks(cell)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rest.map((row, rowIndex) => (
                  <tr key={rowIndex}>
                    {row.map((cell, cellIndex) => (
                      <td key={cellIndex}>{inlineMarks(cell)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )
        }
        const list = listItems(paragraph)
        if (list) {
          const Tag = list.ordered ? 'ol' : 'ul'
          return (
            <Tag key={index} className="vox-chat-list">
              {list.items.map((item, itemIndex) => (
                <li key={itemIndex}>{inlineMarks(item)}</li>
              ))}
            </Tag>
          )
        }
        return (
          <p key={index} className="vox-chat-p">
            {inlineMarks(paragraph)}
          </p>
        )
      })}
    </div>
  )
}

function CodeBlock({ lang, value }: { lang: string; value: string }) {
  const { html, language } = useMemo(() => highlightChatCode(value, lang), [value, lang])
  return (
    <pre className="vox-chat-code hljs" data-lang={lang || language || undefined}>
      <code className="vox-chat-code__hl" dangerouslySetInnerHTML={{ __html: html }} />
    </pre>
  )
}

function formatWorked(ms: number): string {
  const seconds = Math.max(1, Math.round(ms / 1000))
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  return rest ? `${minutes}m ${rest}s` : `${minutes}m`
}

function ActionIcon({ name }: { name: 'up' | 'down' | 'save' | 'copy' | 'branch' | 'retry' }): React.ReactElement {
  const common = {
    width: 15,
    height: 15,
    viewBox: '0 0 16 16',
    fill: 'none',
    'aria-hidden': true as const
  }
  if (name === 'up') {
    return (
      <svg {...common}>
        <path d="M5 7.2V13h-1.2A1.3 1.3 0 0 1 2.5 11.7V8.5A1.3 1.3 0 0 1 3.8 7.2H5Zm0 0L8.2 2.6a1.2 1.2 0 0 1 2.2.7V6h2.3a1.4 1.4 0 0 1 1.4 1.6l-.7 4.2A1.6 1.6 0 0 1 11.8 13H5" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
      </svg>
    )
  }
  if (name === 'down') {
    return (
      <svg {...common}>
        <path d="M11 8.8V3H12.2A1.3 1.3 0 0 1 13.5 4.3v3.2a1.3 1.3 0 0 1-1.3 1.3H11Zm0 0L7.8 13.4a1.2 1.2 0 0 1-2.2-.7V10H3.3A1.4 1.4 0 0 1 1.9 8.4l.7-4.2A1.6 1.6 0 0 1 4.2 3H11" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
      </svg>
    )
  }
  if (name === 'save') {
    return (
      <svg {...common}>
        <circle cx="7" cy="8" r="4.2" stroke="currentColor" strokeWidth="1.2" />
        <path d="M7 6v2.2L8.4 9.4M12.2 4.2v2.2M13.3 5.3h-2.2" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      </svg>
    )
  }
  if (name === 'copy') {
    return (
      <svg {...common}>
        <rect x="5.2" y="4.2" width="7.2" height="8.2" rx="1.2" stroke="currentColor" strokeWidth="1.2" />
        <path d="M3.6 10.6V3.6A1.2 1.2 0 0 1 4.8 2.4h5.4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      </svg>
    )
  }
  if (name === 'branch') {
    return (
      <svg {...common}>
        <path d="M4 3.2v6.2a2.4 2.4 0 0 0 2.4 2.4H8M4 3.2a1.3 1.3 0 1 0 0 .1M12 12.8V8.2M12 12.8a1.3 1.3 0 1 0 .1 0M8 6.2h2.2A1.8 1.8 0 0 1 12 8" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
        <circle cx="4" cy="3.2" r="1.15" stroke="currentColor" strokeWidth="1.2" />
        <circle cx="12" cy="12.6" r="1.15" stroke="currentColor" strokeWidth="1.2" />
      </svg>
    )
  }
  return (
    <svg {...common}>
      <path d="M4.2 6.2A4.2 4.2 0 1 1 8 12.2" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      <path d="M3.2 3.4v3.2h3.2" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

type ChatPlainMessageProps = {
  text: string
  role?: 'user' | 'assistant' | 'note'
  className?: string
  workedMs?: number
  tools?: ToolCallTrace[]
  actions?: boolean
  onRetry?: () => void
  onBranch?: () => void
  'data-chat-index'?: number
}

export const ChatPlainMessage: React.FC<ChatPlainMessageProps> = ({
  text,
  role = 'assistant',
  className,
  workedMs,
  tools,
  actions = true,
  onRetry,
  onBranch,
  'data-chat-index': chatIndex
}) => {
  const segments = splitChatSegments(text)
  const [feedback, setFeedback] = useState<'up' | 'down' | null>(null)
  const [saved, setSaved] = useState(false)
  const [copied, setCopied] = useState(false)
  const showActions = role === 'assistant' && actions
  const { clickableLinks, showWorkedTime, showResponseActions } = useSettings()

  const copyReply = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      const area = document.createElement('textarea')
      area.value = text
      area.setAttribute('readonly', '')
      area.style.position = 'fixed'
      area.style.left = '-9999px'
      document.body.appendChild(area)
      area.select()
      document.execCommand('copy')
      area.remove()
    }
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1200)
  }

  return (
    <div
      className={['vox-chat-msg', `vox-chat-msg--${role}`, className].filter(Boolean).join(' ')}
      data-chat-role={role}
      data-chat-index={chatIndex}
    >
      {showActions && showWorkedTime && typeof workedMs === 'number' && (
        <div className="vox-chat-worked">Worked for {formatWorked(workedMs)}</div>
      )}
      <ToolTrace tools={tools} />
      <LinksContext.Provider value={clickableLinks}>
        {segments.map((seg, i) =>
          seg.kind === 'code' ? (
            <CodeBlock key={`c-${i}`} lang={seg.lang} value={seg.value} />
          ) : (
            <TextBlock key={`t-${i}`} value={seg.value} />
          )
        )}
      </LinksContext.Provider>
      {showActions && showResponseActions && (
        <div className="vox-chat-actions" role="group" aria-label="Response actions">
          <button
            type="button"
            className={feedback === 'up' ? 'is-on' : ''}
            aria-label="Like response"
            aria-pressed={feedback === 'up'}
            onClick={() => setFeedback((current) => (current === 'up' ? null : 'up'))}
          >
            <ActionIcon name="up" />
          </button>
          <button
            type="button"
            className={feedback === 'down' ? 'is-on' : ''}
            aria-label="Dislike response"
            aria-pressed={feedback === 'down'}
            onClick={() => setFeedback((current) => (current === 'down' ? null : 'down'))}
          >
            <ActionIcon name="down" />
          </button>
          <button
            type="button"
            className={saved ? 'is-on' : ''}
            aria-label="Save response"
            aria-pressed={saved}
            onClick={() => setSaved((current) => !current)}
          >
            <ActionIcon name="save" />
          </button>
          <button type="button" aria-label={copied ? 'Copied' : 'Copy response'} onClick={() => void copyReply()}>
            <ActionIcon name="copy" />
          </button>
          <button type="button" aria-label="Branch from this response" onClick={onBranch}>
            <ActionIcon name="branch" />
          </button>
          <button type="button" aria-label="Regenerate response" onClick={onRetry}>
            <ActionIcon name="retry" />
          </button>
        </div>
      )}
    </div>
  )
}
