function TitleBar(): React.JSX.Element {
  return (
    <div className="titlebar">
      <button
        type="button"
        className="tb-btn"
        aria-label="Minimize"
        onClick={() => window.api.minimizeWindow()}
      >
        <svg width="12" height="12" viewBox="0 0 12 12">
          <line x1="1" y1="6" x2="11" y2="6" stroke="currentColor" strokeWidth="1.2" />
        </svg>
      </button>
      <button
        type="button"
        className="tb-btn"
        aria-label="Maximize"
        onClick={() => window.api.toggleMaximizeWindow()}
      >
        <svg width="12" height="12" viewBox="0 0 12 12">
          <rect
            x="2"
            y="2"
            width="8"
            height="8"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.2"
          />
        </svg>
      </button>
      <button
        type="button"
        className="tb-btn tb-close"
        aria-label="Close"
        onClick={() => window.api.closeWindow()}
      >
        <svg width="12" height="12" viewBox="0 0 12 12">
          <path d="M2 2 L10 10 M10 2 L2 10" stroke="currentColor" strokeWidth="1.2" />
        </svg>
      </button>
    </div>
  )
}

export default TitleBar
