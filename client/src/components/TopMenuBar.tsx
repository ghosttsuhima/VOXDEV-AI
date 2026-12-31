import React, { useEffect, useRef, useState } from 'react'
import { menuShortcut } from '../lib/appBehavior'
import './TopMenuBar.css'

export type MenuKey = 'file' | 'edit' | 'view' | 'help'

interface MenuItemAction {
  type: 'item'
  id: string
  label: string
  mnemonicIndex?: number
  shortcut?: string
  checked?: boolean
}

interface MenuItemDivider {
  type: 'divider'
}

type MenuEntry = MenuItemAction | MenuItemDivider

interface TopMenuBarProps {
  statusBarVisible?: boolean
  onToggleStatusBar?: () => void
  onMenuAction?: (actionId: string) => void
}

export const TopMenuBar: React.FC<TopMenuBarProps> = ({
  statusBarVisible = true,
  onToggleStatusBar,
  onMenuAction
}) => {
  const [openMenu, setOpenMenu] = useState<MenuKey | null>(null)
  const menuRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent): void => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpenMenu(null)
      }
    }

    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        setOpenMenu(null)
      }
    }

    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [])

  const menus: Record<MenuKey, { title: string; items: MenuEntry[] }> = {
    file: {
      title: 'File',
      items: [
        {
          type: 'item',
          id: 'file:new-agent',
          label: 'New Agent',
          mnemonicIndex: 4,
          shortcut: 'Ctrl+N'
        },
        {
          type: 'item',
          id: 'file:open-folder',
          label: 'Open Folder',
          mnemonicIndex: 5,
          shortcut: 'Ctrl+O'
        },
        { type: 'divider' },
        { type: 'item', id: 'file:new-browser', label: 'New Browser', mnemonicIndex: 4 },
        { type: 'divider' },
        {
          type: 'item',
          id: 'file:open-ide',
          label: 'Open IDE',
          mnemonicIndex: 5,
          shortcut: 'Ctrl+Shift+N'
        },
        { type: 'divider' },
        {
          type: 'item',
          id: 'file:settings',
          label: 'Settings',
          mnemonicIndex: 0,
          shortcut: 'Ctrl+,'
        },
        { type: 'divider' },
        { type: 'item', id: 'file:exit', label: 'Exit', mnemonicIndex: 1 }
      ]
    },
    edit: {
      title: 'Edit',
      items: [
        { type: 'item', id: 'edit:undo', label: 'Undo', mnemonicIndex: 0, shortcut: 'Ctrl+Z' },
        { type: 'item', id: 'edit:redo', label: 'Redo', mnemonicIndex: 0, shortcut: 'Ctrl+Y' },
        { type: 'divider' },
        { type: 'item', id: 'edit:cut', label: 'Cut', mnemonicIndex: 0, shortcut: 'Ctrl+X' },
        { type: 'item', id: 'edit:copy', label: 'Copy', mnemonicIndex: 0, shortcut: 'Ctrl+C' },
        { type: 'item', id: 'edit:paste', label: 'Paste', mnemonicIndex: 0, shortcut: 'Ctrl+V' },
        { type: 'divider' },
        {
          type: 'item',
          id: 'edit:select-all',
          label: 'Select All',
          mnemonicIndex: 7,
          shortcut: 'Ctrl+A'
        }
      ]
    },
    view: {
      title: 'View',
      items: [
        { type: 'item', id: 'view:files', label: 'Files', mnemonicIndex: 0, shortcut: 'Ctrl+G' },
        {
          type: 'item',
          id: 'view:browser',
          label: 'Browser',
          mnemonicIndex: 0,
          shortcut: 'Ctrl+Shift+B'
        },
        { type: 'divider' },
        {
          type: 'item',
          id: 'view:status-bar',
          label: 'Status Bar',
          mnemonicIndex: 0,
          checked: statusBarVisible
        },
        { type: 'divider' },
        {
          type: 'item',
          id: 'view:zoom-in',
          label: 'Zoom In',
          mnemonicIndex: 0,
          shortcut: 'Ctrl+='
        },
        {
          type: 'item',
          id: 'view:zoom-out',
          label: 'Zoom Out',
          mnemonicIndex: 5,
          shortcut: 'Ctrl+-'
        },
        {
          type: 'item',
          id: 'view:reset-zoom',
          label: 'Reset Zoom',
          mnemonicIndex: 0,
          shortcut: 'Ctrl+0'
        }
      ]
    },
    help: {
      title: 'Help',
      items: [
        {
          type: 'item',
          id: 'help:command-palette',
          label: 'Command Palette',
          mnemonicIndex: 0,
          shortcut: 'Ctrl+K'
        },
        {
          type: 'item',
          id: 'help:keyboard-shortcuts',
          label: 'Keyboard Shortcuts',
          mnemonicIndex: 0,
          shortcut: 'Ctrl+Shift+/'
        },
        { type: 'divider' },
        { type: 'item', id: 'help:view-license', label: 'View License', mnemonicIndex: 5 },
        { type: 'divider' },
        {
          type: 'item',
          id: 'help:export-diagnostics',
          label: 'Export Diagnostics...',
          mnemonicIndex: 0
        },
        { type: 'divider' },
        {
          type: 'item',
          id: 'help:check-updates',
          label: 'Check for Updates...',
          mnemonicIndex: 10
        },
        { type: 'divider' },
        { type: 'item', id: 'help:about', label: 'About VOXDEV AI', mnemonicIndex: 0 }
      ]
    }
  }

  const renderLabel = (label: string, mnemonicIndex?: number): React.ReactNode => {
    if (mnemonicIndex === undefined || mnemonicIndex < 0 || mnemonicIndex >= label.length) {
      return label
    }
    return (
      <>
        {label.slice(0, mnemonicIndex)}
        <span className="ide-menu-mnemonic">{label[mnemonicIndex]}</span>
        {label.slice(mnemonicIndex + 1)}
      </>
    )
  }

  const handleItemClick = (item: MenuItemAction): void => {
    if (item.id === 'view:status-bar') {
      onToggleStatusBar?.()
    } else if (item.id === 'file:exit') {
      window.electronAPI?.windowClose?.()
    }
    onMenuAction?.(item.id)
    setOpenMenu(null)
  }

  return (
    <nav className="ide-menubar" ref={menuRef} aria-label="Application Menu">
      {(Object.keys(menus) as MenuKey[]).map((key) => {
        const menu = menus[key]
        const isOpen = openMenu === key

        return (
          <div key={key} className="ide-menubar__item">
            <button
              type="button"
              className={`ide-menubar__trigger ${isOpen ? 'is-open' : ''}`}
              onClick={() => setOpenMenu(isOpen ? null : key)}
              onMouseEnter={() => {
                if (openMenu && openMenu !== key) {
                  setOpenMenu(key)
                }
              }}
            >
              {menu.title}
            </button>

            {isOpen && (
              <div className="ide-menubar__dropdown" role="menu">
                {menu.items.map((entry, idx) => {
                  if (entry.type === 'divider') {
                    return <div key={`div-${idx}`} className="ide-menubar__divider" />
                  }

                  return (
                    <button
                      key={entry.id}
                      type="button"
                      role="menuitem"
                      className="ide-menubar__option"
                      onClick={() => handleItemClick(entry)}
                    >
                      <span className="ide-menubar__option-left">
                        {entry.checked !== undefined && (
                          <span className="ide-menubar__check" aria-hidden="true">
                            {entry.checked ? (
                              <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
                                <path
                                  d="M3.2 8.4L6.4 11.6L12.8 4.8"
                                  stroke="currentColor"
                                  strokeWidth="1.6"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                />
                              </svg>
                            ) : null}
                          </span>
                        )}
                        <span>{renderLabel(entry.label, entry.mnemonicIndex)}</span>
                      </span>

                      {menuShortcut(entry.id, entry.shortcut, 'home') && (
                        <span className="ide-menubar__shortcut">
                          {menuShortcut(entry.id, entry.shortcut, 'home')}
                        </span>
                      )}
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        )
      })}
    </nav>
  )
}

export default TopMenuBar
