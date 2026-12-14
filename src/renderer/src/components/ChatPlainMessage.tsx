import React, { useMemo } from 'react'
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

function CodeBlock({ lang, value }: { lang: string; value: string }) {
  const { html, language } = useMemo(() => highlightChatCode(value, lang), [value, lang])
  return (
    <pre className="vox-chat-code hljs" data-lang={lang || language || undefined}>
      <code className="vox-chat-code__hl" dangerouslySetInnerHTML={{ __html: html }} />
    </pre>
  )
}

type ChatPlainMessageProps = {
  text: string
  role?: 'user' | 'assistant' | 'note'
  className?: string
  'data-chat-index'?: number
}

export const ChatPlainMessage: React.FC<ChatPlainMessageProps> = ({
  text,
  role = 'assistant',
  className,
  'data-chat-index': chatIndex
}) => {
  const segments = splitChatSegments(text)
  return (
    <div
      className={['vox-chat-msg', `vox-chat-msg--${role}`, className].filter(Boolean).join(' ')}
      data-chat-role={role}
      data-chat-index={chatIndex}
    >
      {segments.map((seg, i) =>
        seg.kind === 'code' ? (
          <CodeBlock key={`c-${i}`} lang={seg.lang} value={seg.value} />
        ) : (
          <div key={`t-${i}`} className="vox-chat-text">
            {seg.value}
          </div>
        )
      )}
    </div>
  )
}
