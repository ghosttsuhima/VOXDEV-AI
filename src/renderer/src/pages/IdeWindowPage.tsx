import React, { useEffect, useState } from 'react'
import './IdeWindowPage.css'
import { IdeMenuBar, type IdeUiToggles } from '../components/IdeMenuBar'
import voxdevLogo from '../assets/voxdev-mark.png'

interface IdeWindowPageProps {
  folderName: string
  folderPath: string
}

interface OpenFile {
  id: string
  name: string
  content: string
}

interface TermSession {
  id: string
  title: string
  lines: string[]
}

type SideView = 'explorer' | 'search' | 'scm' | 'run' | 'extensions'
type PanelTab = 'problems' | 'output' | 'debug' | 'terminal'
type AgentMode = 'Agent' | 'Plan'

const GEAR =
  'M12 9C10.3425 9 9.00002 10.3425 9.00002 12C9.00002 13.6575 10.3425 15 12 15C13.6575 15 15 13.6575 15 12C15 10.3425 13.6575 9 12 9ZM12 13.5C11.172 13.5 10.5 12.828 10.5 12C10.5 11.172 11.172 10.5 12 10.5C12.828 10.5 13.5 11.172 13.5 12C13.5 12.828 12.828 13.5 12 13.5ZM21.8475 14.5725L19.9185 12.942C19.8675 12.8985 19.8195 12.8505 19.776 12.7995C19.332 12.279 19.3965 11.5005 19.9185 11.058L21.8475 9.4275C22.0395 9.2655 22.113 9.0045 22.0365 8.766C21.579 7.3545 20.823 6.06 19.8285 4.962C19.7085 4.83 19.5405 4.758 19.368 4.758C19.2975 4.758 19.227 4.77 19.1595 4.794L16.779 5.6415C16.716 5.664 16.65 5.682 16.584 5.694C16.509 5.7075 16.434 5.715 16.3605 5.715C15.7725 5.715 15.2505 5.298 15.141 4.701L14.6865 2.223C14.6415 1.977 14.451 1.782 14.205 1.7295C13.485 1.5765 12.7485 1.5 12.0015 1.5C11.2545 1.5 10.5165 1.578 9.79652 1.7295C9.55052 1.782 9.36002 1.977 9.31502 2.223L8.86202 4.701C8.85002 4.767 8.83202 4.8315 8.80952 4.8945C8.62802 5.4 8.15102 5.715 7.64102 5.715C7.50302 5.715 7.36202 5.691 7.22402 5.643L4.84352 4.7955C4.77602 4.7715 4.70402 4.7595 4.63502 4.7595C4.46252 4.7595 4.29452 4.8315 4.17452 4.9635C3.17852 6.0615 2.42402 7.356 1.96502 8.7675C1.88702 9.006 1.96202 9.267 2.15402 9.429L4.08302 11.0595C4.13402 11.103 4.18202 11.151 4.22552 11.202C4.66952 11.7225 4.60502 12.501 4.08302 12.9435L2.15402 14.574C1.96202 14.736 1.88852 14.997 1.96502 15.2355C2.42252 16.647 3.17852 17.9415 4.17452 19.0395C4.29452 19.1715 4.46252 19.2435 4.63502 19.2435C4.70552 19.2435 4.77602 19.2315 4.84352 19.2075L7.22402 18.36C7.28702 18.3375 7.35302 18.3195 7.41902 18.3075C7.49402 18.294 7.56902 18.288 7.64252 18.288C8.23052 18.288 8.75252 18.705 8.86202 19.302L9.31502 21.78C9.36002 22.026 9.55052 22.221 9.79652 22.2735C10.5165 22.4265 11.2545 22.503 12.0015 22.503C12.7485 22.503 13.4865 22.425 14.205 22.2735C14.451 22.221 14.6415 22.026 14.6865 21.78L15.141 19.302C15.153 19.236 15.171 19.1715 15.1935 19.1085C15.375 18.603 15.852 18.288 16.362 18.288C16.5 18.288 16.641 18.312 16.779 18.36L19.158 19.2075C19.227 19.2315 19.2975 19.2435 19.3665 19.2435C19.539 19.2435 19.707 19.1715 19.827 19.0395C20.823 17.9415 21.5775 16.647 22.035 15.2355C22.113 14.997 22.038 14.736 21.846 14.574L21.8475 14.5725ZM19.092 17.589L17.2815 16.944C16.9845 16.839 16.6755 16.785 16.362 16.785C15.2085 16.785 14.1705 17.514 13.782 18.5985C13.731 18.738 13.6935 18.882 13.6665 19.029L13.3215 20.9055C12.8865 20.9685 12.444 21 12.0015 21C11.559 21 11.1165 20.9685 10.68 20.904L10.3365 19.0275C10.098 17.727 8.96552 16.7835 7.64252 16.7835C7.48052 16.7835 7.31552 16.7985 7.14902 16.8285C7.00352 16.8555 6.86102 16.893 6.72002 16.9425L4.90952 17.5875C4.35752 16.896 3.91652 16.1385 3.59102 15.321L5.05202 14.0865C5.61152 13.614 5.95202 12.951 6.01202 12.222C6.07202 11.493 5.84252 10.785 5.36702 10.227C5.27102 10.1145 5.16452 10.008 5.05202 9.912L3.59102 8.6775C3.91652 7.86 4.35752 7.101 4.90952 6.411L6.72002 7.056C7.01702 7.161 7.32602 7.215 7.64102 7.215C8.79452 7.215 9.83252 6.486 10.221 5.4015C10.272 5.2605 10.3095 5.1165 10.3365 4.971L10.68 3.0945C11.1165 3.0315 11.559 2.9985 12.0015 2.9985C12.444 2.9985 12.8865 3.03 13.3215 3.093L13.665 4.9695C13.9035 6.27 15.036 7.2135 16.359 7.2135C16.521 7.2135 16.686 7.1985 16.851 7.1685C16.9965 7.1415 17.1405 7.104 17.2815 7.0545L19.092 6.4095C19.644 7.0995 20.085 7.8585 20.4105 8.676L18.951 9.9105C18.3915 10.383 18.0495 11.046 17.991 11.775C17.931 12.504 18.1605 13.2135 18.636 13.77C18.7335 13.884 18.8385 13.989 18.9525 14.085L20.4135 15.3195C20.088 16.137 19.647 16.896 19.095 17.586L19.092 17.589Z'
const OPEN_EXTERNAL =
  'M15 9.5V12.5C15 13.879 13.879 15 12.5 15H3.5C2.121 15 1 13.879 1 12.5V3.5C1 2.121 2.121 1 3.5 1H6.5C6.776 1 7 1.224 7 1.5C7 1.776 6.776 2 6.5 2H3.5C2.673 2 2 2.673 2 3.5V12.5C2 13.327 2.673 14 3.5 14H12.5C13.327 14 14 13.327 14 12.5V9.5C14 9.224 14.224 9 14.5 9C14.776 9 15 9.224 15 9.5ZM14.5 1H9.5C9.224 1 9 1.224 9 1.5C9 1.776 9.224 2 9.5 2H13.293L9.147 6.146C8.952 6.341 8.952 6.658 9.147 6.853C9.245 6.951 9.373 6.999 9.501 6.999C9.629 6.999 9.757 6.95 9.855 6.853L14.001 2.707V6.5C14.001 6.776 14.225 7 14.501 7C14.777 7 15.001 6.776 15.001 6.5V1.5C15.001 1.224 14.777 1 14.501 1H14.5Z'

function LayoutIcon({
  kind,
  on
}: {
  kind: 'left' | 'bottom' | 'right'
  on: boolean
}): React.ReactElement {
  const frame =
    'M3.25 1.15h9.5a2.1 2.1 0 0 1 2.1 2.1v9.5a2.1 2.1 0 0 1-2.1 2.1h-9.5a2.1 2.1 0 0 1-2.1-2.1v-9.5a2.1 2.1 0 0 1 2.1-2.1z'
  const hollow =
    'M4.25 2.35h7.5a1 1 0 0 1 1 1v9.3a1 1 0 0 1-1 1h-7.5a1 1 0 0 1-1-1v-9.3a1 1 0 0 1 1-1z'
  const holes = {
    left: 'M6.2 2.35h5.55a1 1 0 0 1 1 1v9.3a1 1 0 0 1-1 1H6.2V2.35z',
    bottom: 'M4.25 2.35h7.5a1 1 0 0 1 1 1V9.65H3.25V3.35a1 1 0 0 1 1-1z',
    right: 'M4.25 2.35H9.75v11.3H4.25a1 1 0 0 1-1-1v-9.3a1 1 0 0 1 1-1z'
  }
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path fillRule="evenodd" d={`${frame}${on ? holes[kind] : hollow}`} />
      {!on && kind === 'left' && <path d="M5.95 1.15h1.15V14.85H5.95z" />}
      {!on && kind === 'bottom' && <path d="M1.15 9.45h13.7v1.15H1.15z" />}
      {!on && kind === 'right' && <path d="M8.9 1.15h1.15V14.85H8.9z" />}
    </svg>
  )
}

const MODELS = ['Auto', 'Composer 2.5', 'Sonnet 4.5']

export const IdeWindowPage: React.FC<IdeWindowPageProps> = ({ folderName, folderPath }) => {
  const displayName = folderName || 'Folder'
  const [folderOpen, setFolderOpen] = useState(true)
  const [files, setFiles] = useState<OpenFile[]>([])
  const [openIds, setOpenIds] = useState<string[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [sideView, setSideView] = useState<SideView>('explorer')
  const [search, setSearch] = useState('')
  const [panelTab, setPanelTab] = useState<PanelTab>('terminal')
  const [editorSplit, setEditorSplit] = useState<'single' | 'right' | 'down'>('single')
  const [agentMode, setAgentMode] = useState<AgentMode>('Agent')
  const [model, setModel] = useState(MODELS[0])
  const [modelMenu, setModelMenu] = useState(false)
  const [agentDraft, setAgentDraft] = useState('')
  const [messages, setMessages] = useState<{ role: 'user' | 'note'; text: string }[]>([])
  const [terminals, setTerminals] = useState<TermSession[]>([
    { id: 'term-1', title: 'powershell', lines: [`PS ${folderPath || displayName}>`] }
  ])
  const [activeTerm, setActiveTerm] = useState('term-1')
  const [termDraft, setTermDraft] = useState('')
  const [cursor, setCursor] = useState({ line: 1, col: 1 })
  const [zoom, setZoom] = useState(100)
  const [toast, setToast] = useState<string | null>(null)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [toggles, setToggles] = useState<IdeUiToggles>({
    autoSave: false,
    wordWrap: false,
    primarySidebar: true,
    secondarySidebar: true,
    bottomPanel: true,
    statusBar: true
  })

  const activeFile = files.find((file) => file.id === activeId) ?? null
  const visibleFiles = files.filter((file) =>
    file.name.toLowerCase().includes(search.trim().toLowerCase())
  )

  const showToast = (message: string): void => {
    setToast(message)
  }

  const openFile = (file: OpenFile): void => {
    setOpenIds((ids) => (ids.includes(file.id) ? ids : [...ids, file.id]))
    setActiveId(file.id)
  }

  const createFile = (): void => {
    const next = files.filter((file) => file.name.startsWith('Untitled')).length + 1
    const file: OpenFile = { id: `file-${Date.now()}`, name: `Untitled-${next}`, content: '' }
    setFiles((current) => [...current, file])
    openFile(file)
    setSideView('explorer')
    setToggles((current) => ({ ...current, primarySidebar: true }))
  }

  const closeFile = (id: string): void => {
    const next = openIds.filter((openId) => openId !== id)
    setOpenIds(next)
    setActiveId((current) => (current === id ? (next[next.length - 1] ?? null) : current))
  }

  const updateActive = (content: string): void => {
    if (!activeId) return
    setFiles((current) => current.map((file) => (file.id === activeId ? { ...file, content } : file)))
  }

  const addTerminal = (): void => {
    const id = `term-${Date.now()}`
    setTerminals((current) => [
      ...current,
      { id, title: `powershell ${current.length + 1}`, lines: [`PS ${folderPath || displayName}>`] }
    ])
    setActiveTerm(id)
    setPanelTab('terminal')
    setToggles((current) => ({ ...current, bottomPanel: true }))
  }

  const runTerminalLine = (): void => {
    const command = termDraft.trim()
    if (!command) return
    setTerminals((current) =>
      current.map((term) =>
        term.id === activeTerm
          ? {
              ...term,
              lines: [...term.lines, `> ${command}`, 'Preview only. No command was run.']
            }
          : term
      )
    )
    setTermDraft('')
  }

  const sendAgent = (): void => {
    const text = agentDraft.trim()
    if (!text) return
    setMessages((current) => [
      ...current,
      { role: 'user', text },
      { role: 'note', text: 'Preview only. Agent actions will be added later.' }
    ])
    setAgentDraft('')
  }

  const handleAction = (actionId: string): void => {
    if (actionId === 'file:new-text' || actionId === 'file:new-file') {
      createFile()
      return
    }
    if (actionId === 'file:new-window' || actionId === 'file:new-agents-window') {
      const payload = { folderName: displayName, folderPath }
      if (window.electronAPI?.openIdeWindow) void window.electronAPI.openIdeWindow(payload)
      else showToast('New window is available in the Electron app.')
      return
    }
    if (actionId === 'file:close-editor') {
      if (activeId) closeFile(activeId)
      return
    }
    if (actionId === 'file:close-folder') {
      setFolderOpen(false)
      setFiles([])
      setOpenIds([])
      setActiveId(null)
      return
    }
    if (actionId === 'file:close-window' || actionId === 'file:exit') {
      window.electronAPI?.windowClose?.()
      return
    }
    if (actionId === 'file:save' || actionId === 'file:save-all') {
      showToast(activeFile ? `Saved ${activeFile.name}` : 'Nothing to save')
      return
    }
    if (actionId === 'file:auto-save') {
      setToggles((current) => ({ ...current, autoSave: !current.autoSave }))
      return
    }
    if (actionId === 'view:word-wrap') {
      setToggles((current) => ({ ...current, wordWrap: !current.wordWrap }))
      return
    }
    if (actionId === 'app:primary-sidebar' || actionId === 'view:explorer') {
      if (actionId === 'view:explorer') setSideView('explorer')
      setToggles((current) => ({
        ...current,
        primarySidebar: actionId === 'view:explorer' ? true : !current.primarySidebar
      }))
      return
    }
    if (actionId === 'view:search') {
      setSideView('search')
      setToggles((current) => ({ ...current, primarySidebar: true }))
      return
    }
    if (actionId === 'view:scm') {
      setSideView('scm')
      setToggles((current) => ({ ...current, primarySidebar: true }))
      return
    }
    if (actionId === 'view:run') {
      setSideView('run')
      setToggles((current) => ({ ...current, primarySidebar: true }))
      return
    }
    if (actionId === 'view:extensions') {
      setSideView('extensions')
      setToggles((current) => ({ ...current, primarySidebar: true }))
      return
    }
    if (actionId === 'app:secondary-sidebar') {
      setToggles((current) => ({ ...current, secondarySidebar: !current.secondarySidebar }))
      return
    }
    if (actionId === 'app:panel' || actionId === 'view:terminal') {
      setPanelTab('terminal')
      setToggles((current) => ({
        ...current,
        bottomPanel: actionId === 'view:terminal' ? true : !current.bottomPanel
      }))
      return
    }
    if (actionId === 'view:problems') {
      setPanelTab('problems')
      setToggles((current) => ({ ...current, bottomPanel: true }))
      return
    }
    if (actionId === 'view:output') {
      setPanelTab('output')
      setToggles((current) => ({ ...current, bottomPanel: true }))
      return
    }
    if (actionId === 'view:debug-console') {
      setPanelTab('debug')
      setToggles((current) => ({ ...current, bottomPanel: true }))
      return
    }
    if (actionId === 'app:status-bar') {
      setToggles((current) => ({ ...current, statusBar: !current.statusBar }))
      return
    }
    if (actionId === 'layout:single') {
      setEditorSplit('single')
      return
    }
    if (actionId === 'layout:split-right' || actionId === 'layout:two-cols') {
      setEditorSplit('right')
      return
    }
    if (actionId === 'layout:split-down' || actionId === 'layout:split-up') {
      setEditorSplit('down')
      return
    }
    if (actionId === 'app:zoom-in') {
      setZoom((value) => Math.min(160, value + 10))
      return
    }
    if (actionId === 'app:zoom-out') {
      setZoom((value) => Math.max(70, value - 10))
      return
    }
    if (actionId === 'app:zoom-reset') {
      setZoom(100)
      return
    }
    if (actionId === 'term:new' || actionId === 'term:split') {
      addTerminal()
      return
    }
    if (actionId === 'view:command-palette' || actionId === 'help:command-palette') {
      setPaletteOpen(true)
      return
    }
    if (actionId.startsWith('file:recent:')) {
      showToast(actionId.slice('file:recent:'.length))
      return
    }
    showToast(actionId.split(':').slice(1).join(' ').replaceAll('-', ' ') || actionId)
  }

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 1600)
    return () => window.clearTimeout(timer)
  }, [toast])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const key = event.key.toLowerCase()
      if ((event.ctrlKey || event.metaKey) && event.altKey && key === 'b') {
        event.preventDefault()
        setToggles((current) => ({ ...current, secondarySidebar: !current.secondarySidebar }))
      } else if ((event.ctrlKey || event.metaKey) && key === 'b' && !event.shiftKey && !event.altKey) {
        event.preventDefault()
        setToggles((current) => ({ ...current, primarySidebar: !current.primarySidebar }))
      } else if ((event.ctrlKey || event.metaKey) && key === 'j' && !event.altKey) {
        event.preventDefault()
        setToggles((current) => ({ ...current, bottomPanel: !current.bottomPanel }))
      } else if (event.altKey && key === 'z') {
        event.preventDefault()
        setToggles((current) => ({ ...current, wordWrap: !current.wordWrap }))
      } else if ((event.ctrlKey || event.metaKey) && key === 's') {
        event.preventDefault()
        showToast(activeFile ? `Saved ${activeFile.name}` : 'Nothing to save')
      } else if ((event.ctrlKey || event.metaKey) && event.shiftKey && key === 'p') {
        event.preventDefault()
        setPaletteOpen(true)
      } else if ((event.ctrlKey || event.metaKey) && key === ',') {
        event.preventDefault()
        setSettingsOpen((open) => !open)
      } else if (event.key === 'Escape') {
        setPaletteOpen(false)
        setModelMenu(false)
        setSettingsOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [activeFile])

  const editor = (label: string): React.ReactNode => (
    <div className="iwp-code-editor">
      <div className="iwp-editor-tabbar">
        {openIds.map((id) => {
          const file = files.find((item) => item.id === id)
          if (!file) return null
          return (
            <div key={id} className="iwp-editor-tab">
              <button type="button" onClick={() => setActiveId(id)}>
                {file.name}
              </button>
              <button type="button" aria-label={`Close ${file.name}`} onClick={() => closeFile(id)}>
                ×
              </button>
            </div>
          )
        })}
      </div>
      {activeFile ? (
        <textarea
          className={`iwp-textarea ${toggles.wordWrap ? 'is-wrap' : ''}`}
          style={{ fontSize: `${13 * (zoom / 100)}px` }}
          aria-label={label}
          value={activeFile.content}
          onChange={(event) => updateActive(event.target.value)}
          onClick={(event) => {
            const value = event.currentTarget.value.slice(0, event.currentTarget.selectionStart)
            const lines = value.split('\n')
            setCursor({ line: lines.length, col: lines[lines.length - 1].length + 1 })
          }}
        />
      ) : (
        <div className="iwp-welcome">
          <div>{folderOpen ? displayName : 'No folder open'}</div>
          <div className="iwp-shortcuts">
            <div>
              <span>New Text File</span>
              <kbd>Ctrl+N</kbd>
            </div>
            <div>
              <span>Show All Commands</span>
              <kbd>Ctrl+Shift+P</kbd>
            </div>
          </div>
          {!folderOpen && (
            <button type="button" className="iwp-upgrade-btn" onClick={() => setFolderOpen(true)}>
              Reopen {displayName}
            </button>
          )}
        </div>
      )}
    </div>
  )

  return (
    <div
      className="iwp-shell"
      onMouseDown={(event) => {
        if (!(event.target as HTMLElement).closest('.iwp-settings-anchor')) setSettingsOpen(false)
      }}
    >
      <header className="iwp-titlebar">
        <div className="iwp-titlebar__left">
          <div className="iwp-logo-box">
            <img src={voxdevLogo} alt="" width={16} height={16} />
          </div>
          <IdeMenuBar
            toggles={toggles}
            recentFolders={folderOpen ? [displayName] : []}
            onAction={handleAction}
          />
          <button
            type="button"
            className="iwp-icon-btn"
            title="Toggle Primary Side Bar (Ctrl+B)"
            aria-label="Toggle Primary Side Bar (Ctrl+B)"
            aria-pressed={toggles.primarySidebar}
            onClick={() => setToggles((current) => ({ ...current, primarySidebar: !current.primarySidebar }))}
          >
            <LayoutIcon kind="left" on={toggles.primarySidebar} />
          </button>
        </div>
        <div className="iwp-titlebar__center">{folderOpen ? displayName : 'VOXDEV AI'}</div>
        <div className="iwp-titlebar__right">
          <div className="iwp-layout-toggles">
            <button
              type="button"
              className="iwp-icon-btn"
              title="Toggle Panel (Ctrl+J)"
              aria-label="Toggle Panel (Ctrl+J)"
              aria-pressed={toggles.bottomPanel}
              onClick={() => setToggles((current) => ({ ...current, bottomPanel: !current.bottomPanel }))}
            >
              <LayoutIcon kind="bottom" on={toggles.bottomPanel} />
            </button>
            <button
              type="button"
              className="iwp-icon-btn"
              title="Toggle Secondary Side Bar (Ctrl+Alt+B)"
              aria-label="Toggle Secondary Side Bar (Ctrl+Alt+B)"
              aria-pressed={toggles.secondarySidebar}
              onClick={() =>
                setToggles((current) => ({ ...current, secondarySidebar: !current.secondarySidebar }))
              }
            >
              <LayoutIcon kind="right" on={toggles.secondarySidebar} />
            </button>
            <div className="iwp-settings-anchor">
              <button
                type="button"
                className={`iwp-icon-btn ${settingsOpen ? 'is-active' : ''}`}
                title="Settings (Ctrl+,)"
                aria-label="Settings (Ctrl+,)"
                aria-expanded={settingsOpen}
                onMouseDown={(event) => event.stopPropagation()}
                onClick={() => setSettingsOpen((open) => !open)}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d={GEAR} />
                </svg>
              </button>
              {settingsOpen && (
                <div className="iwp-settings-menu" role="menu">
                  <button
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={toggles.statusBar}
                    onClick={() => setToggles((current) => ({ ...current, statusBar: !current.statusBar }))}
                  >
                    <span>Status Bar</span>
                    <span>{toggles.statusBar ? 'On' : 'Off'}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={toggles.wordWrap}
                    onClick={() => setToggles((current) => ({ ...current, wordWrap: !current.wordWrap }))}
                  >
                    <span>Word Wrap</span>
                    <span>Alt+Z</span>
                  </button>
                  <button
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={toggles.autoSave}
                    onClick={() => setToggles((current) => ({ ...current, autoSave: !current.autoSave }))}
                  >
                    <span>Auto Save</span>
                    <span>{toggles.autoSave ? 'On' : 'Off'}</span>
                  </button>
                </div>
              )}
            </div>
            <button
              type="button"
              className="iwp-agents-btn"
              title="Agents Window"
              aria-label="Agents Window"
              onClick={() => setToggles((current) => ({ ...current, secondarySidebar: true }))}
            >
              <span>Agents Window</span>
              <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                <path d={OPEN_EXTERNAL} />
              </svg>
            </button>
          </div>
          <div className="iwp-win-controls">
            <button type="button" aria-label="Minimize" onClick={() => window.electronAPI?.windowMinimize?.()}>
              –
            </button>
            <button type="button" aria-label="Maximize" onClick={() => window.electronAPI?.windowMaximize?.()}>
              □
            </button>
            <button
              type="button"
              className="is-close"
              aria-label="Close"
              onClick={() => window.electronAPI?.windowClose?.()}
            >
              ×
            </button>
          </div>
        </div>
      </header>

      <div className="iwp-body">
        {toggles.primarySidebar && (
          <aside className="iwp-explorer">
            <div className="iwp-explorer__header">
              {sideView === 'explorer' && 'Explorer'}
              {sideView === 'search' && 'Search'}
              {sideView === 'scm' && 'Source Control'}
              {sideView === 'run' && 'Run'}
              {sideView === 'extensions' && 'Extensions'}
            </div>
            {sideView === 'explorer' && (
              <>
                <div className="iwp-explorer__folder-title" title={folderPath}>
                  {folderOpen ? displayName : 'No folder'}
                </div>
                <div className="iwp-explorer__tree">
                  {folderOpen &&
                    (files.length === 0 ? (
                      <div className="iwp-section-row">No files yet. Use File → New Text File.</div>
                    ) : (
                      files.map((file) => (
                        <button
                          key={file.id}
                          type="button"
                          className={`iwp-tree-row ${file.id === activeId ? 'is-selected' : ''}`}
                          onClick={() => openFile(file)}
                        >
                          {file.name}
                        </button>
                      ))
                    ))}
                </div>
              </>
            )}
            {sideView === 'search' && (
              <div className="iwp-explorer__tree">
                <input
                  className="iwp-term-form"
                  value={search}
                  placeholder="Search files"
                  onChange={(event) => setSearch(event.target.value)}
                  style={{
                    width: '100%',
                    background: '#191919',
                    border: '1px solid #2b2b2b',
                    color: '#eee',
                    borderRadius: 6,
                    padding: '6px 8px'
                  }}
                />
                {visibleFiles.map((file) => (
                  <button key={file.id} type="button" className="iwp-tree-row" onClick={() => openFile(file)}>
                    {file.name}
                  </button>
                ))}
              </div>
            )}
            {sideView === 'scm' && <div className="iwp-section-row">No source control changes in this preview.</div>}
            {sideView === 'run' && <div className="iwp-section-row">No debug configurations yet.</div>}
            {sideView === 'extensions' && <div className="iwp-section-row">Extensions will be added later.</div>}
          </aside>
        )}

        <section className="iwp-center">
          <div
            className="iwp-editor-stage"
            style={{ flexDirection: editorSplit === 'down' ? 'column' : 'row' }}
          >
            {editor('Editor')}
            {editorSplit !== 'single' && editor('Split editor')}
          </div>

          {toggles.bottomPanel && (
            <div className="iwp-bottom-panel">
              <div className="iwp-bottom-panel__header">
                <div className="iwp-bottom-tabs">
                  {(['problems', 'output', 'debug', 'terminal'] as PanelTab[]).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      className={panelTab === tab ? 'is-active' : ''}
                      onClick={() => setPanelTab(tab)}
                    >
                      {tab[0].toUpperCase() + tab.slice(1)}
                    </button>
                  ))}
                </div>
                <div className="iwp-bottom-actions">
                  <button type="button" title="New terminal" onClick={addTerminal}>
                    +
                  </button>
                  <button
                    type="button"
                    title="Hide panel"
                    onClick={() => setToggles((current) => ({ ...current, bottomPanel: false }))}
                  >
                    ×
                  </button>
                </div>
              </div>
              <div className="iwp-terminal-body">
                <div className="iwp-terminal-output">
                  {panelTab === 'terminal' && (
                    <>
                      {(terminals.find((term) => term.id === activeTerm)?.lines ?? []).map((line, index) => (
                        <div key={`${line}-${index}`} className="iwp-term-line">
                          {line}
                        </div>
                      ))}
                      <form
                        className="iwp-term-form"
                        onSubmit={(event) => {
                          event.preventDefault()
                          runTerminalLine()
                        }}
                      >
                        <span>&gt;</span>
                        <input
                          value={termDraft}
                          aria-label="Terminal input"
                          onChange={(event) => setTermDraft(event.target.value)}
                        />
                      </form>
                    </>
                  )}
                  {panelTab === 'problems' && <div className="iwp-term-muted">No problems detected.</div>}
                  {panelTab === 'output' && <div className="iwp-term-muted">Output is empty.</div>}
                  {panelTab === 'debug' && <div className="iwp-term-muted">Debug console is idle.</div>}
                </div>
                {panelTab === 'terminal' && (
                  <div className="iwp-terminal-list">
                    {terminals.map((term) => (
                      <button
                        key={term.id}
                        type="button"
                        className={term.id === activeTerm ? 'is-active' : ''}
                        onClick={() => setActiveTerm(term.id)}
                      >
                        {term.title}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </section>

        {toggles.secondarySidebar && (
          <aside className="iwp-agent-panel">
            <div className="iwp-agent-header">
              <span>New Agent</span>
              <div className="iwp-agent-header__actions">
                <button type="button" title="New chat" onClick={() => setMessages([])}>
                  +
                </button>
                <button
                  type="button"
                  title="Hide agent"
                  onClick={() => setToggles((current) => ({ ...current, secondarySidebar: false }))}
                >
                  ×
                </button>
              </div>
            </div>
            <div className="iwp-agent-messages">
              {messages.map((message, index) => (
                <div
                  key={`${message.role}-${index}`}
                  className={`iwp-msg ${message.role === 'user' ? 'iwp-msg--user' : 'iwp-msg--assistant'}`}
                >
                  {message.text}
                </div>
              ))}
            </div>
            <div className="iwp-agent-composer">
              <textarea
                rows={3}
                placeholder="Plan, Build, / for skills, @ for context"
                value={agentDraft}
                onChange={(event) => setAgentDraft(event.target.value)}
              />
              <div className="iwp-agent-composer__footer">
                <button
                  type="button"
                  className="iwp-mini-pill"
                  onClick={() => setAgentMode((mode) => (mode === 'Agent' ? 'Plan' : 'Agent'))}
                >
                  {agentMode}
                </button>
                <div style={{ position: 'relative' }}>
                  <button type="button" className="iwp-mini-pill" onClick={() => setModelMenu((open) => !open)}>
                    {model}
                  </button>
                  {modelMenu && (
                    <div className="iwp-model-menu">
                      {MODELS.map((item) => (
                        <button
                          key={item}
                          type="button"
                          onClick={() => {
                            setModel(item)
                            setModelMenu(false)
                          }}
                        >
                          {item}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <button type="button" className="iwp-send-btn" aria-label="Send" onClick={sendAgent}>
                  ↑
                </button>
              </div>
            </div>
          </aside>
        )}
      </div>

      {toggles.statusBar && (
        <footer className="iwp-statusbar">
          <span>{folderOpen ? displayName : 'No folder'}</span>
          <div className="iwp-statusbar__right">
            <span>
              Ln {cursor.line}, Col {cursor.col}
            </span>
            <span>{toggles.wordWrap ? 'Wrap' : 'No wrap'}</span>
            <span>{zoom}%</span>
          </div>
        </footer>
      )}

      {paletteOpen && (
        <div className="iwp-toast" style={{ top: 48, bottom: 'auto', left: '50%', right: 'auto' }}>
          <button type="button" onClick={() => setPaletteOpen(false)}>
            Command Palette
          </button>
          <div>
            <button type="button" onClick={() => { createFile(); setPaletteOpen(false) }}>
              New Text File
            </button>
          </div>
        </div>
      )}

      {toast && <div className="iwp-toast">{toast}</div>}
    </div>
  )
}

export default IdeWindowPage
