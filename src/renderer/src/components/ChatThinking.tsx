import React from 'react'
import './ChatThinking.css'

/** Cursor/Glass-style thinking row: muted shimmer text, no card. */
export const ChatThinking: React.FC<{ className?: string }> = ({ className }) => {
  return (
    <div
      className={['vox-chat-thinking', className].filter(Boolean).join(' ')}
      role="status"
      aria-live="polite"
      aria-label="Thinking"
      data-chat-thinking=""
    >
      <span className="vox-chat-thinking__label">Thinking</span>
    </div>
  )
}
