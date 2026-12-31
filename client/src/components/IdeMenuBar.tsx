import React, { useEffect, useRef, useState } from "react";
import { menuShortcut } from "../lib/appBehavior";
import "./IdeMenuBar.css";

export type IdeMenuKey =
  | "file"
  | "edit"
  | "selection"
  | "view"
  | "go"
  | "run"
  | "terminal"
  | "help";

interface MenuItem {
  type: "item";
  id: string;
  label: string;
  shortcut?: string;
  checked?: boolean;
  disabled?: boolean;
  submenu?: MenuEntry[];
}

interface MenuDivider {
  type: "divider";
}

type MenuEntry = MenuItem | MenuDivider;

export interface IdeUiToggles {
  autoSave: boolean;
  wordWrap: boolean;
  primarySidebar: boolean;
  secondarySidebar: boolean;
  bottomPanel: boolean;
  statusBar: boolean;
}

interface IdeMenuBarProps {
  toggles: IdeUiToggles;
  recentFolders: string[];
  onAction: (actionId: string) => void;
}

export const IdeMenuBar: React.FC<IdeMenuBarProps> = ({
  toggles,
  recentFolders,
  onAction,
}) => {
  const [openMenu, setOpenMenu] = useState<IdeMenuKey | null>(null);
  const [openSubPath, setOpenSubPath] = useState<string[]>([]);
  const navRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (navRef.current && !navRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
        setOpenSubPath([]);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpenMenu(null);
        setOpenSubPath([]);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, []);

  const menus: Record<IdeMenuKey, { title: string; items: MenuEntry[] }> = {
    file: {
      title: "File",
      items: [
        { type: "item", id: "file:new-text", label: "New Text File", shortcut: "Ctrl+N" },
        { type: "item", id: "file:new-file", label: "New File...", shortcut: "Ctrl+Alt+Win+N" },
        { type: "item", id: "file:new-window", label: "New Window", shortcut: "Ctrl+Shift+N" },
        { type: "item", id: "file:new-agents-window", label: "New Agents Window" },
        {
          type: "item",
          id: "file:new-window-profile",
          label: "New Window with Profile",
          submenu: [{ type: "item", id: "file:new-profile", label: "New Profile..." }],
        },
        { type: "divider" },
        { type: "item", id: "file:open-file", label: "Open File...", shortcut: "Ctrl+O" },
        { type: "item", id: "file:open-folder", label: "Open Folder...", shortcut: "Ctrl+K Ctrl+O" },
        { type: "item", id: "file:open-workspace", label: "Open Workspace from File..." },
        {
          type: "item",
          id: "file:open-recent",
          label: "Open Recent",
          submenu: [
            { type: "item", id: "file:reopen-closed", label: "Reopen Closed Editor", shortcut: "Ctrl+Shift+T" },
            { type: "divider" },
            ...recentFolders.map((folder) => ({
              type: "item" as const,
              id: `file:recent:${folder}`,
              label: folder,
            })),
            { type: "divider" },
            { type: "item", id: "file:recent-more", label: "More...", shortcut: "Ctrl+R" },
            { type: "item", id: "file:recent-clear", label: "Clear Recently Opened..." },
          ],
        },
        { type: "divider" },
        { type: "item", id: "file:add-folder", label: "Add Folder to Workspace..." },
        { type: "item", id: "file:save-workspace", label: "Save Workspace As..." },
        { type: "item", id: "file:duplicate-workspace", label: "Duplicate Workspace" },
        { type: "divider" },
        { type: "item", id: "file:save", label: "Save", shortcut: "Ctrl+S" },
        { type: "item", id: "file:save-as", label: "Save As...", shortcut: "Ctrl+Shift+S" },
        { type: "item", id: "file:save-all", label: "Save All", shortcut: "Ctrl+K S" },
        { type: "divider" },
        {
          type: "item",
          id: "file:share",
          label: "Share",
          submenu: [{ type: "item", id: "file:export-profile", label: "Export Profile (Default)..." }],
        },
        { type: "divider" },
        { type: "item", id: "file:auto-save", label: "Auto Save", checked: toggles.autoSave },
        {
          type: "item",
          id: "file:preferences",
          label: "Preferences",
          submenu: [
            { type: "item", id: "pref:profiles", label: "Profiles" },
            { type: "item", id: "pref:voxdev-settings", label: "VOXDEV AI Settings", shortcut: "Ctrl+Shift+J" },
            { type: "item", id: "pref:vscode-settings", label: "Settings", shortcut: "Ctrl+," },
            { type: "item", id: "pref:extensions", label: "Extensions", shortcut: "Ctrl+Shift+X" },
            { type: "item", id: "pref:shortcuts", label: "Keyboard Shortcuts", shortcut: "Ctrl+K Ctrl+S" },
            { type: "item", id: "pref:snippets", label: "Configure Snippets" },
            { type: "item", id: "pref:tasks", label: "Tasks" },
            {
              type: "item",
              id: "pref:themes",
              label: "Themes",
              submenu: [
                { type: "item", id: "theme:color", label: "Color Theme", shortcut: "Ctrl+K Ctrl+T" },
                { type: "item", id: "theme:file-icon", label: "File Icon Theme" },
                { type: "item", id: "theme:product-icon", label: "Product Icon Theme" },
              ],
            },
            { type: "divider" },
            { type: "item", id: "pref:online-services", label: "Online Services Settings" },
          ],
        },
        { type: "divider" },
        { type: "item", id: "file:revert", label: "Revert File" },
        { type: "item", id: "file:close-editor", label: "Close Editor", shortcut: "Ctrl+F4" },
        { type: "item", id: "file:close-folder", label: "Close Folder", shortcut: "Ctrl+K F" },
        { type: "item", id: "file:close-window", label: "Close Window", shortcut: "Alt+F4" },
        { type: "divider" },
        { type: "item", id: "file:exit", label: "Exit" },
      ],
    },
    edit: {
      title: "Edit",
      items: [
        { type: "item", id: "edit:undo", label: "Undo", shortcut: "Ctrl+Z" },
        { type: "item", id: "edit:redo", label: "Redo", shortcut: "Ctrl+Y" },
        { type: "divider" },
        { type: "item", id: "edit:cut", label: "Cut", shortcut: "Ctrl+X" },
        { type: "item", id: "edit:copy", label: "Copy", shortcut: "Ctrl+C" },
        { type: "item", id: "edit:paste", label: "Paste", shortcut: "Ctrl+V" },
        { type: "divider" },
        { type: "item", id: "edit:find", label: "Find", shortcut: "Ctrl+F" },
        { type: "item", id: "edit:replace", label: "Replace", shortcut: "Ctrl+H" },
        { type: "divider" },
        { type: "item", id: "edit:find-in-files", label: "Find in Files", shortcut: "Ctrl+Shift+F" },
        { type: "item", id: "edit:replace-in-files", label: "Replace in Files", shortcut: "Ctrl+Shift+H" },
        { type: "divider" },
        { type: "item", id: "edit:line-comment", label: "Toggle Line Comment", shortcut: "Ctrl+/" },
        { type: "item", id: "edit:block-comment", label: "Toggle Block Comment", shortcut: "Shift+Alt+A" },
        { type: "item", id: "edit:emmet", label: "Emmet: Expand Abbreviation", shortcut: "Tab" },
      ],
    },
    selection: {
      title: "Selection",
      items: [
        { type: "item", id: "sel:all", label: "Select All", shortcut: "Ctrl+A" },
        { type: "item", id: "sel:expand", label: "Expand Selection", shortcut: "Shift+Alt+Right" },
        { type: "item", id: "sel:shrink", label: "Shrink Selection", shortcut: "Shift+Alt+Left" },
        { type: "divider" },
        { type: "item", id: "sel:copy-up", label: "Copy Line Up", shortcut: "Shift+Alt+Up" },
        { type: "item", id: "sel:copy-down", label: "Copy Line Down", shortcut: "Shift+Alt+Down" },
        { type: "item", id: "sel:move-up", label: "Move Line Up", shortcut: "Alt+Up" },
        { type: "item", id: "sel:move-down", label: "Move Line Down", shortcut: "Alt+Down" },
        { type: "item", id: "sel:duplicate", label: "Duplicate Selection" },
        { type: "divider" },
        { type: "item", id: "sel:cursor-above", label: "Add Cursor Above", shortcut: "Ctrl+Alt+Up" },
        { type: "item", id: "sel:cursor-below", label: "Add Cursor Below", shortcut: "Ctrl+Alt+Down" },
        { type: "item", id: "sel:cursor-ends", label: "Add Cursors to Line Ends", shortcut: "Shift+Alt+I" },
        { type: "item", id: "sel:next-occ", label: "Add Next Occurrence", shortcut: "Ctrl+D" },
        { type: "item", id: "sel:prev-occ", label: "Add Previous Occurrence" },
        { type: "item", id: "sel:all-occ", label: "Select All Occurrences", shortcut: "Ctrl+Shift+L" },
        { type: "divider" },
        { type: "item", id: "sel:ctrl-click", label: "Switch to Ctrl+Click for Multi-Cursor" },
        { type: "item", id: "sel:column-mode", label: "Column Selection Mode" },
      ],
    },
    view: {
      title: "View",
      items: [
        { type: "item", id: "view:command-palette", label: "Command Palette...", shortcut: "Ctrl+Shift+P" },
        { type: "item", id: "view:open-view", label: "Open View..." },
        { type: "divider" },
        {
          type: "item",
          id: "view:appearance",
          label: "Appearance",
          submenu: [
            { type: "item", id: "app:fullscreen", label: "Full Screen", shortcut: "F11" },
            { type: "item", id: "app:zen", label: "Zen Mode", shortcut: "Ctrl+K Z" },
            { type: "item", id: "app:centered", label: "Centered Layout" },
            { type: "item", id: "app:browser", label: "Open Browser" },
            { type: "divider" },
            { type: "item", id: "app:primary-sidebar", label: "Primary Side Bar", shortcut: "Ctrl+B", checked: toggles.primarySidebar },
            { type: "item", id: "app:secondary-sidebar", label: "Secondary Side Bar", shortcut: "Ctrl+Alt+B", checked: toggles.secondarySidebar },
            { type: "item", id: "app:status-bar", label: "Status Bar", checked: toggles.statusBar },
            { type: "item", id: "app:panel", label: "Panel", shortcut: "Ctrl+J", checked: toggles.bottomPanel },
            { type: "divider" },
            { type: "item", id: "app:zoom-in", label: "Zoom In", shortcut: "Ctrl+=" },
            { type: "item", id: "app:zoom-out", label: "Zoom Out", shortcut: "Ctrl+-" },
            { type: "item", id: "app:zoom-reset", label: "Reset Zoom", shortcut: "Ctrl+0" },
          ],
        },
        {
          type: "item",
          id: "view:editor-layout",
          label: "Editor Layout",
          submenu: [
            { type: "item", id: "layout:split-up", label: "Split Up" },
            { type: "item", id: "layout:split-down", label: "Split Down" },
            { type: "item", id: "layout:split-left", label: "Split Left" },
            { type: "item", id: "layout:split-right", label: "Split Right" },
            { type: "divider" },
            { type: "item", id: "layout:single", label: "Single" },
            { type: "item", id: "layout:two-cols", label: "Two Columns" },
            { type: "item", id: "layout:grid", label: "Grid (2x2)" },
            { type: "item", id: "layout:flip", label: "Flip Layout", shortcut: "Shift+Alt+0" },
          ],
        },
        { type: "divider" },
        { type: "item", id: "view:explorer", label: "Explorer", shortcut: "Ctrl+Shift+E" },
        { type: "item", id: "view:search", label: "Search", shortcut: "Ctrl+Shift+F" },
        { type: "item", id: "view:scm", label: "Source Control", shortcut: "Ctrl+Shift+G" },
        { type: "item", id: "view:run", label: "Run", shortcut: "Ctrl+Shift+D" },
        { type: "item", id: "view:extensions", label: "Extensions", shortcut: "Ctrl+Shift+X" },
        { type: "divider" },
        { type: "item", id: "view:problems", label: "Problems", shortcut: "Ctrl+Shift+M" },
        { type: "item", id: "view:output", label: "Output", shortcut: "Ctrl+Shift+U" },
        { type: "item", id: "view:debug-console", label: "Debug Console", shortcut: "Ctrl+Shift+Y" },
        { type: "item", id: "view:terminal", label: "Terminal", shortcut: "Ctrl+`" },
        { type: "divider" },
        { type: "item", id: "view:word-wrap", label: "Word Wrap", shortcut: "Alt+Z", checked: toggles.wordWrap },
      ],
    },
    go: {
      title: "Go",
      items: [
        { type: "item", id: "go:back", label: "Back", shortcut: "Alt+Left" },
        { type: "item", id: "go:forward", label: "Forward", shortcut: "Alt+Right" },
        { type: "item", id: "go:last-edit", label: "Last Edit Location", shortcut: "Ctrl+K Ctrl+Q" },
        { type: "divider" },
        {
          type: "item",
          id: "go:switch-group",
          label: "Switch Group",
          submenu: [
            { type: "item", id: "go:group-1", label: "Group 1", shortcut: "Ctrl+1" },
            { type: "item", id: "go:group-2", label: "Group 2", shortcut: "Ctrl+2" },
            { type: "item", id: "go:group-3", label: "Group 3", shortcut: "Ctrl+3" },
            { type: "divider" },
            { type: "item", id: "go:next-group", label: "Next Group" },
            { type: "item", id: "go:prev-group", label: "Previous Group" },
          ],
        },
        { type: "divider" },
        { type: "item", id: "go:file", label: "Go to File...", shortcut: "Ctrl+P" },
        { type: "item", id: "go:symbol-ws", label: "Go to Symbol in Workspace...", shortcut: "Ctrl+T" },
        { type: "item", id: "go:symbol-ed", label: "Go to Symbol in Editor...", shortcut: "Ctrl+Shift+O" },
        { type: "item", id: "go:definition", label: "Go to Definition", shortcut: "F12" },
        { type: "item", id: "go:references", label: "Go to References", shortcut: "Shift+F12" },
        { type: "item", id: "go:add-chat", label: "Add Symbol to Current Chat", shortcut: "Ctrl+L" },
        { type: "item", id: "go:add-new-chat", label: "Add Symbol to New Chat", shortcut: "Ctrl+I" },
        { type: "divider" },
        { type: "item", id: "go:line", label: "Go to Line/Column...", shortcut: "Ctrl+G" },
        { type: "item", id: "go:bracket", label: "Go to Bracket", shortcut: "Ctrl+Shift+\\" },
        { type: "divider" },
        { type: "item", id: "go:next-problem", label: "Next Problem", shortcut: "F8" },
        { type: "item", id: "go:prev-problem", label: "Previous Problem", shortcut: "Shift+F8" },
      ],
    },
    run: {
      title: "Run",
      items: [
        { type: "item", id: "run:run-file", label: "Run File", shortcut: "F5" },
        { type: "item", id: "run:start", label: "Start Debugging", shortcut: "F5" },
        { type: "item", id: "run:without-debug", label: "Run Without Debugging", shortcut: "Ctrl+F5" },
        { type: "item", id: "run:stop", label: "Stop Debugging", shortcut: "Shift+F5", disabled: true },
        { type: "item", id: "run:restart", label: "Restart Debugging", shortcut: "Ctrl+Shift+F5", disabled: true },
        { type: "divider" },
        { type: "item", id: "run:open-config", label: "Open Configurations" },
        { type: "item", id: "run:add-config", label: "Add Configuration..." },
        { type: "divider" },
        { type: "item", id: "run:toggle-bp", label: "Toggle Breakpoint", shortcut: "F9" },
        {
          type: "item",
          id: "run:new-bp",
          label: "New Breakpoint",
          submenu: [
            { type: "item", id: "bp:conditional", label: "Conditional Breakpoint..." },
            { type: "item", id: "bp:edit", label: "Edit Breakpoint" },
            { type: "item", id: "bp:inline", label: "Inline Breakpoint", shortcut: "Shift+F9" },
            { type: "item", id: "bp:function", label: "Function Breakpoint..." },
            { type: "item", id: "bp:logpoint", label: "Logpoint..." },
            { type: "item", id: "bp:triggered", label: "Triggered Breakpoint..." },
          ],
        },
        { type: "divider" },
        { type: "item", id: "run:enable-all-bp", label: "Enable All Breakpoints" },
        { type: "item", id: "run:disable-all-bp", label: "Disable All Breakpoints" },
        { type: "item", id: "run:remove-all-bp", label: "Remove All Breakpoints" },
        { type: "divider" },
        { type: "item", id: "run:install-debuggers", label: "Install Additional Debuggers..." },
      ],
    },
    terminal: {
      title: "Terminal",
      items: [
        { type: "item", id: "term:new", label: "New Terminal", shortcut: "Ctrl+Shift+`" },
        { type: "item", id: "term:split", label: "Split Terminal", shortcut: "Ctrl+Shift+5" },
        { type: "divider" },
        { type: "item", id: "term:run-task", label: "Run Task..." },
        { type: "item", id: "term:run-build", label: "Run Build Task...", shortcut: "Ctrl+Shift+B" },
      ],
    },
    help: {
      title: "Help",
      items: [
        { type: "item", id: "help:welcome", label: "Welcome" },
        { type: "item", id: "help:command-palette", label: "Show All Commands", shortcut: "Ctrl+Shift+P" },
        { type: "item", id: "help:docs", label: "Documentation" },
        { type: "divider" },
        { type: "item", id: "help:about", label: "About VOXDEV AI" },
      ],
    },
  };

  const renderEntries = (entries: MenuEntry[], depth = 0) => (
    <div className={depth === 0 ? "imb-dropdown" : "imb-submenu"} role="menu">
      {entries.map((entry, idx) => {
        if (entry.type === "divider") {
          return <div key={`div-${depth}-${idx}`} className="imb-divider" />;
        }

        const hasSub = !!entry.submenu?.length;
        const shortcut = menuShortcut(entry.id, entry.shortcut);
        const isSubOpen = openSubPath[depth] === entry.id;

        return (
          <div
            key={entry.id}
            className="imb-item-wrap"
            onMouseEnter={() => {
              const next = openSubPath.slice(0, depth);
              if (hasSub) next[depth] = entry.id;
              setOpenSubPath(next);
            }}
          >
            <button
              type="button"
              role="menuitem"
              disabled={entry.disabled}
              className={`imb-item ${isSubOpen ? "is-hovered" : ""}`}
              onClick={() => {
                if (hasSub) return;
                onAction(entry.id);
                setOpenMenu(null);
                setOpenSubPath([]);
              }}
            >
              <span className="imb-item__left">
                <span className="imb-check">
                  {entry.checked ? "✓" : ""}
                </span>
                <span>{entry.label}</span>
              </span>
              <span className="imb-item__right">
                {shortcut && <span className="imb-shortcut">{shortcut}</span>}
                {hasSub && <span className="imb-arrow">›</span>}
              </span>
            </button>

            {hasSub && isSubOpen && renderEntries(entry.submenu!, depth + 1)}
          </div>
        );
      })}
    </div>
  );

  return (
    <nav className="imb-root" ref={navRef} aria-label="IDE Menu Bar">
      {(Object.keys(menus) as IdeMenuKey[]).map((key) => {
        const isOpen = openMenu === key;
        return (
          <div key={key} className="imb-top-item">
            <button
              type="button"
              className={`imb-trigger ${isOpen ? "is-open" : ""}`}
              onClick={() => {
                setOpenMenu(isOpen ? null : key);
                setOpenSubPath([]);
              }}
              onMouseEnter={() => {
                if (openMenu && openMenu !== key) {
                  setOpenMenu(key);
                  setOpenSubPath([]);
                }
              }}
            >
              {menus[key].title}
            </button>
            {isOpen && renderEntries(menus[key].items, 0)}
          </div>
        );
      })}
    </nav>
  );
};

export default IdeMenuBar;