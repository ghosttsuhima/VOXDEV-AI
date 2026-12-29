import React from 'react'
import './ProjectZipCard.css'

export function ProjectZipCard({
  name,
  onDownload
}: {
  name: string
  onDownload: () => void
}): React.JSX.Element {
  return (
    <button type="button" className="project-zip-card" onClick={onDownload}>
      <span className="project-zip-card__icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="18" height="18">
          <path
            d="M7 3.5h7.2L19 8.3V20a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 6 20V5A1.5 1.5 0 0 1 7.5 3.5H7Z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
          />
          <path d="M14 3.8V8h4.4" fill="none" stroke="currentColor" strokeWidth="1.6" />
        </svg>
      </span>
      <span className="project-zip-card__meta">
        <span className="project-zip-card__name">{name}</span>
        <span className="project-zip-card__kind">ZIP</span>
      </span>
      <span className="project-zip-card__download" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="18" height="18">
          <path d="M12 4v11" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M7.5 11.5 12 16l4.5-4.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M5 19.5h14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      </span>
    </button>
  )
}
