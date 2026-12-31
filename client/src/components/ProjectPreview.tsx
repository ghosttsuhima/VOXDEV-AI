import React from 'react'
import { openExternal, useSettings } from '../lib/appBehavior'
import './ProjectPreview.css'

export function ProjectPreview({ url, title }: { url: string; title: string }): React.JSX.Element {
  const { inlinePreview } = useSettings()
  if (!inlinePreview) {
    return (
      <button type="button" className="project-preview-link" onClick={() => openExternal(url)}>
        Open {title} in browser ↗
      </button>
    )
  }
  return (
    <div className="project-preview">
      <iframe
        className="project-preview__frame"
        title={title}
        src={url}
        sandbox="allow-scripts allow-same-origin allow-forms"
      />
    </div>
  )
}
