import React from 'react'
import './VoiceCaption.css'

type VoiceCaptionProps = {
  text: string
  live?: boolean
}

/** Subtitle bar. Words are already revealed one at a time by the caller. */
export function VoiceCaption({ text, live = false }: VoiceCaptionProps): React.ReactElement | null {
  if (!text) return null
  return (
    <div className="vox-caption" role="status" aria-live="polite">
      <span className="vox-caption__text">{text}</span>
      {live && <span className="vox-caption__caret" aria-hidden="true" />}
    </div>
  )
}
