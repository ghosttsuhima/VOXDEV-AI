import React from 'react'
import './ProjectPreview.css'

export function ProjectPreview({ url, title }: { url: string; title: string }): React.JSX.Element {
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
