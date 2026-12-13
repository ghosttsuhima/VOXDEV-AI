import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'fs'
import { join } from 'path'

const PRODUCT_PATCH: Record<string, string> = {
  nameShort: 'VOXDEV',
  nameLong: 'VOXDEV AI',
  applicationName: 'voxdev-ai',
  dataFolderName: '.voxdev-ai',
  win32DirName: 'VOXDEV AI',
  win32NameVersion: 'VOXDEV AI',
  win32ShellNameShort: 'V&OXDEV AI',
  win32AppUserModelId: 'com.voxdev.ai',
  darwinBundleIdentifier: 'com.voxdev.ai',
  linuxDesktopName: 'com.voxdev.ai',
  linuxIconName: 'voxdev-ai',
  urlProtocol: 'voxdev-ai',
  reportIssueUrl: 'https://github.com/ghosttsuhima/VOXDEV-AI/issues',
  licenseUrl: 'https://github.com/ghosttsuhima/VOXDEV-AI',
  documentationUrl: 'https://github.com/ghosttsuhima/VOXDEV-AI',
  serverApplicationName: 'voxdev-ai-server',
  serverDataFolderName: '.voxdev-ai-server'
}

/** Default workbench settings — clean editor, no Copilot/chat chrome. */
export const VOXDEV_WORKBENCH_SETTINGS: Record<string, unknown> = {
  'workbench.startupEditor': 'none',
  'workbench.welcomePage.walkthroughs.openOnInstall': false,
  'workbench.tips.enabled': false,
  'workbench.colorTheme': 'Default Dark Modern',
  // VOXDEV owns Explorer — hide all engine chrome so center is code-only.
  'workbench.activityBar.location': 'hidden',
  'workbench.statusBar.visible': false,
  'window.menuBarVisibility': 'hidden',
  'window.titleBarStyle': 'native',
  'workbench.sideBar.location': 'left',
  'workbench.secondarySideBar.defaultVisibility': 'hidden',
  'workbench.layoutControl.enabled': false,
  'workbench.editor.showTabs': 'multiple',
  'workbench.editor.empty.hint': 'hidden',
  'workbench.editor.enablePreview': false,
  // Maximize code surface; keep the vertical scrollbar on the right edge.
  'editor.minimap.enabled': false,
  'editor.minimap.autohide': 'none',
  'breadcrumbs.enabled': false,
  'editor.overviewRulerBorder': false,
  'editor.scrollbar.vertical': 'visible',
  'editor.scrollbar.horizontal': 'auto',
  'editor.scrollbar.verticalScrollbarSize': 12,
  'editor.scrollbar.horizontalScrollbarSize': 10,
  'editor.padding': { top: 4, bottom: 4 },
  'chat.commandCenter.enabled': false,
  'chat.viewSessions.enabled': false,
  'chat.editor.enabled': false,
  'inlineChat.enabled': false,
  'inlineChat2.enabled': false,
  'github.copilot.enable': { '*': false },
  'github.copilot.editor.enableAutoCompletions': false,
  'telemetry.telemetryLevel': 'off',
  'update.mode': 'none',
  'extensions.ignoreRecommendations': true,
  'security.workspace.trust.enabled': false,
  'security.workspace.trust.startupPrompt': 'never',
  'security.workspace.trust.banner': 'never'
}

export function applyProductBranding(packageRoot: string): void {
  const productPath = join(packageRoot, 'lib', 'vscode', 'product.json')
  if (!existsSync(productPath)) return

  let product: Record<string, unknown>
  try {
    product = JSON.parse(readFileSync(productPath, 'utf8')) as Record<string, unknown>
  } catch {
    return
  }

  // Always re-apply branding keys so upgrades cannot revive VS/Copilot marketing.
  const backupPath = `${productPath}.voxdev-bak`
  if (!existsSync(backupPath)) {
    writeFileSync(backupPath, JSON.stringify(product, null, 2), 'utf8')
  }

  Object.assign(product, PRODUCT_PATCH)
  delete product.releaseNotesUrl
  delete product.introductoryVideosUrl
  delete product.tipsAndTricksUrl
  delete product.newsletterSignupUrl
  delete product.twitterUrl
  delete product.requestFeatureUrl
  delete product.reportMarketplaceIssueUrl

  writeFileSync(productPath, JSON.stringify(product, null, 2), 'utf8')
}

export function seedWorkbenchUserSettings(userDataDir: string): void {
  const userDir = join(userDataDir, 'User')
  mkdirSync(userDir, { recursive: true })
  const settingsPath = join(userDir, 'settings.json')

  let existing: Record<string, unknown> = {}
  if (existsSync(settingsPath)) {
    try {
      existing = JSON.parse(readFileSync(settingsPath, 'utf8')) as Record<string, unknown>
    } catch {
      existing = {}
    }
  }

  // Our keys win every boot so chat/auxiliary sidebar cannot stick from a prior session.
  const merged = { ...existing, ...VOXDEV_WORKBENCH_SETTINGS }
  writeFileSync(settingsPath, JSON.stringify(merged, null, 2), 'utf8')

  // Drop workspace UI state (SQLite + JSON) that restores Copilot Chat / empty watermark layout.
  resetWorkbenchUiState(userDataDir)
}

function resetWorkbenchUiState(userDataDir: string): void {
  const workspaceRoot = join(userDataDir, 'User', 'workspaceStorage')
  if (existsSync(workspaceRoot)) {
    try {
      rmSync(workspaceRoot, { recursive: true, force: true })
    } catch {
      /* ignore locked files */
    }
  }

  const globalStorage = join(userDataDir, 'User', 'globalStorage', 'storage.json')
  if (!existsSync(globalStorage)) return
  try {
    const data = JSON.parse(readFileSync(globalStorage, 'utf8')) as Record<string, unknown>
    let changed = false
    for (const key of Object.keys(data)) {
      if (/auxiliaryBar|secondarySideBar|chat\.view|copilot/i.test(key)) {
        delete data[key]
        changed = true
      }
    }
    if (data['workbench.auxiliaryBar.visible'] === true) {
      data['workbench.auxiliaryBar.visible'] = false
      changed = true
    }
    if (changed) writeFileSync(globalStorage, JSON.stringify(data), 'utf8')
  } catch {
    /* ignore */
  }
}

/**
 * Injected into the code-server guest: hide ALL engine chrome (activity bar,
 * sidebar, title, chat). VOXDEV's left Explorer is the only project panel.
 */
export const VOXDEV_DEBRAND_CSS = `
html, body, .monaco-workbench, .monaco-workbench-container {
  width: 100% !important;
  height: 100% !important;
  margin: 0 !important;
  padding: 0 !important;
  overflow: hidden !important;
  background: #1e1e1e !important;
  border: 0 !important;
  box-shadow: none !important;
}

/* Strip every non-editor chrome part */
.monaco-workbench .part.activitybar,
.monaco-workbench .part.sidebar,
.monaco-workbench .part.titlebar,
.monaco-workbench .part.statusbar,
.monaco-workbench .part.auxiliarybar,
.monaco-workbench .part.panel,
div[id="workbench.parts.activitybar"],
div[id="workbench.parts.sidebar"],
div[id="workbench.parts.titlebar"],
div[id="workbench.parts.statusbar"],
div[id="workbench.parts.auxiliarybar"],
.monaco-workbench .activitybar,
.monaco-workbench .sidebar,
.monaco-workbench .titlebar,
.compositebar,
.monaco-workbench .part.banner,
.gettingStartedContainer,
.gettingStartedCategoriesContainer,
.monaco-workbench .part.editor > .content .welcomePage,
.editor-group-watermark,
.monaco-workbench .editor-group-container.empty .editor-group-watermark,
.interactive-session,
.chat-viewpane,
.chat-welcome-view,
.chat-view-container,
.pane-body.chat-view,
.monaco-workbench .monaco-sash,
[aria-label*="Deploy code-server" i],
[aria-label*="Visual Studio Code" i],
[aria-label*="Get Started with VS" i],
[aria-label*="Chat" i].action-label,
[aria-label*="Copilot" i],
[aria-label="Toggle Chat"],
[title*="Copilot" i],
[title*="Open Chat" i],
[title*="Toggle Chat" i],
.monaco-workbench .codicon-comment-discussion,
.monaco-workbench .codicon-chat-sparkle,
.monaco-workbench .codicon-copilot,
button[aria-label="Sign In"],
a[aria-label*="Sign In" i],
a[href*="coder.com"],
a[href*="code.visualstudio.com"],
a[href*="aka.ms/vscode"] {
  display: none !important;
  width: 0 !important;
  min-width: 0 !important;
  max-width: 0 !important;
  height: 0 !important;
  visibility: hidden !important;
  pointer-events: none !important;
}

/*
 * Ghost grid slots still reserve space after parts are display:none.
 * Collapse those split-view-views; expand every ancestor of the editor.
 */
.monaco-workbench .split-view-view:has(> .part.titlebar),
.monaco-workbench .split-view-view:has(> .part.statusbar),
.monaco-workbench .split-view-view:has(> .part.activitybar),
.monaco-workbench .split-view-view:has(> .part.sidebar),
.monaco-workbench .split-view-view:has(> .part.panel),
.monaco-workbench .split-view-view:has(> .part.auxiliarybar),
.monaco-workbench .split-view-view:has(> .part.banner) {
  display: none !important;
  width: 0 !important;
  height: 0 !important;
  min-width: 0 !important;
  max-width: 0 !important;
  left: 0 !important;
  top: 0 !important;
  visibility: hidden !important;
  pointer-events: none !important;
}

/* Only pin layout chrome — never Monaco internals (overflow-guard / scrollable),
 * or switching files paints a black editor. */
.monaco-workbench .split-view-view:has(> .part.editor),
.monaco-workbench .part.editor,
div[id="workbench.parts.editor"],
.monaco-workbench .part.editor > .content {
  position: absolute !important;
  left: 0 !important;
  top: 0 !important;
  right: 0 !important;
  bottom: 0 !important;
  width: 100% !important;
  height: 100% !important;
  margin: 0 !important;
  max-width: none !important;
  max-height: none !important;
  min-width: 0 !important;
  border: 0 !important;
  box-shadow: none !important;
}

/* Expand editor-bearing grid branches without crushing Monaco's scroll DOM. */
.monaco-workbench .split-view-view:has(.part.editor) {
  left: 0 !important;
  top: 0 !important;
  width: 100% !important;
  height: 100% !important;
}


/* Native VOXDEV chrome — match IdeWindowPage center (#121212 / #1e1e1e) */
.monaco-workbench,
.monaco-workbench .part.editor,
.monaco-workbench .editor-group-container,
.monaco-workbench .monaco-editor,
.monaco-workbench .monaco-editor-background,
.monaco-workbench .margin-view-overlays {
  background-color: #1e1e1e !important;
}

.monaco-workbench .editor-group-container > .title,
.monaco-workbench .tabs-and-actions-container,
.monaco-workbench .tabs-container,
.monaco-workbench .editor-group-container > .title .tabs-and-actions-container {
  background: #121212 !important;
  border: 0 !important;
  border-bottom: 1px solid #222222 !important;
  box-shadow: none !important;
}

.monaco-workbench .tab,
.monaco-workbench .tab .tab-label {
  background: transparent !important;
  border: 0 !important;
  box-shadow: none !important;
  color: #9a9a9a !important;
}

.monaco-workbench .tab.active,
.monaco-workbench .tab.active .tab-label {
  background: #1e1e1e !important;
  color: #e8e8e8 !important;
}

.monaco-workbench .editor-actions,
.monaco-workbench .title-actions,
.monaco-workbench .editor-group-container > .title .editor-actions {
  background: #121212 !important;
}

.monaco-workbench .part {
  border-color: transparent !important;
}

/* Maximize code width: no minimap / breadcrumbs; scrollbar glued to the right. */
.monaco-workbench .minimap,
.monaco-workbench .minimap-widgets,
.monaco-workbench .breadcrumbs-below-tabs,
.monaco-workbench .monaco-breadcrumbs-container {
  display: none !important;
  width: 0 !important;
  max-width: 0 !important;
  visibility: hidden !important;
  pointer-events: none !important;
}

.monaco-editor .scrollbar.vertical,
.monaco-editor .invisible.scrollbar.vertical,
.monaco-editor .visible.scrollbar.vertical {
  left: auto !important;
  right: 0 !important;
}

.monaco-editor .decorationsOverviewRuler {
  right: 0 !important;
  left: auto !important;
}
`

/** Hide chrome, collapse ghost grid slots, keep editor filling the viewport. */
export const VOXDEV_WORKBENCH_BOOT_JS = `
(() => {
  if (window.__voxdevNativeFill3) return;
  window.__voxdevNativeFill3 = true;
  const HIDE = '.part.activitybar, .part.sidebar, .part.titlebar, .part.statusbar, .part.auxiliarybar, .part.panel, .editor-group-watermark, .chat-welcome-view, .interactive-session, .monaco-sash, .minimap';
  const CHROME_VIEW = ':scope > .part.titlebar, :scope > .part.statusbar, :scope > .part.activitybar, :scope > .part.sidebar, :scope > .part.panel, :scope > .part.auxiliarybar, :scope > .part.banner';
  const pin = (el) => {
    if (!(el instanceof HTMLElement)) return;
    el.style.setProperty('position', 'absolute', 'important');
    el.style.setProperty('left', '0px', 'important');
    el.style.setProperty('top', '0px', 'important');
    el.style.setProperty('right', '0px', 'important');
    el.style.setProperty('bottom', '0px', 'important');
    el.style.setProperty('width', '100%', 'important');
    el.style.setProperty('height', '100%', 'important');
    el.style.setProperty('margin', '0', 'important');
    el.style.setProperty('min-width', '0', 'important');
    el.style.setProperty('max-width', 'none', 'important');
    el.style.setProperty('transform', 'none', 'important');
    el.style.setProperty('border', '0', 'important');
    el.style.setProperty('box-shadow', 'none', 'important');
  };
  const collapse = (el) => {
    if (!(el instanceof HTMLElement)) return;
    el.style.setProperty('display', 'none', 'important');
    el.style.setProperty('width', '0px', 'important');
    el.style.setProperty('height', '0px', 'important');
    el.style.setProperty('min-width', '0px', 'important');
    el.style.setProperty('max-width', '0px', 'important');
    el.style.setProperty('left', '0px', 'important');
    el.style.setProperty('top', '0px', 'important');
    el.style.setProperty('visibility', 'hidden', 'important');
    el.style.setProperty('pointer-events', 'none', 'important');
  };
  const relayoutMonaco = () => {
    const group = document.querySelector('.editor-group-container');
    const container = document.querySelector('.editor-container');
    const monaco = document.querySelector('.monaco-editor');
    if (!(group instanceof HTMLElement) || !(container instanceof HTMLElement) || !(monaco instanceof HTMLElement)) return;
    const title = group.querySelector(':scope > .title');
    const titleH = title instanceof HTMLElement ? title.getBoundingClientRect().height : 35;
    const gw = Math.max(0, Math.round(group.getBoundingClientRect().width));
    const gh = Math.max(0, Math.round(group.getBoundingClientRect().height - titleH));
    if (gw < 80 || gh < 80) return;
    container.style.setProperty('width', gw + 'px', 'important');
    container.style.setProperty('height', gh + 'px', 'important');
    const instance = container.querySelector('.editor-instance');
    if (instance instanceof HTMLElement) {
      instance.style.setProperty('width', gw + 'px', 'important');
      instance.style.setProperty('height', gh + 'px', 'important');
    }
    monaco.style.setProperty('width', gw + 'px', 'important');
    monaco.style.setProperty('height', gh + 'px', 'important');
    const guard = monaco.querySelector('.overflow-guard');
    if (guard instanceof HTMLElement) {
      guard.style.setProperty('width', gw + 'px', 'important');
      guard.style.setProperty('height', gh + 'px', 'important');
    }
    const margin = monaco.querySelector('.margin');
    const mw = margin instanceof HTMLElement ? Math.round(margin.getBoundingClientRect().width) || 64 : 64;
    if (margin instanceof HTMLElement) margin.style.setProperty('height', gh + 'px', 'important');
    const scrollable = monaco.querySelector('.editor-scrollable');
    if (scrollable instanceof HTMLElement) {
      scrollable.style.setProperty('width', Math.max(0, gw - mw) + 'px', 'important');
      scrollable.style.setProperty('height', gh + 'px', 'important');
    }
    monaco.querySelectorAll('.scrollbar.vertical, .decorationsOverviewRuler').forEach((bar) => {
      if (!(bar instanceof HTMLElement)) return;
      bar.style.setProperty('left', 'auto', 'important');
      bar.style.setProperty('right', '0px', 'important');
      bar.style.setProperty('height', gh + 'px', 'important');
    });
  };
  const fill = () => {
    if (window.__voxdevFillPaused) return;
    document.querySelectorAll(HIDE).forEach(collapse);
    document.querySelectorAll('.split-view-view').forEach((view) => {
      if (!(view instanceof HTMLElement)) return;
      if (view.querySelector(CHROME_VIEW)) collapse(view);
    });
    const editor = document.querySelector('.part.editor');
    if (!editor) return;
    pin(editor);
    const content = editor.querySelector(':scope > .content');
    if (content) pin(content);
    let el = editor.parentElement;
    while (el && el !== document.body) {
      if (el.classList && el.classList.contains('split-view-view')) pin(el);
      el = el.parentElement;
    }
    relayoutMonaco();
  };
  window.__voxdevFill = fill;
  fill();
  let n = 0;
  const timer = setInterval(() => {
    fill();
    n += 1;
    if (n > 60) clearInterval(timer);
  }, 250);
  window.addEventListener('resize', fill);
})();
`

/** Open a workspace file inside the engine editor (called from VOXDEV Explorer). */
export function buildOpenFileScript(filePath: string): string {
  const escaped = JSON.stringify(filePath.replace(/\\/g, '/'))
  const base = JSON.stringify(filePath.replace(/\\/g, '/').split('/').pop() || filePath)
  return `
(async () => {
  const full = ${escaped};
  const base = ${base};
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const fire = (opts) => document.dispatchEvent(new KeyboardEvent('keydown', Object.assign({ bubbles: true, cancelable: true, composed: true }, opts)));
  window.__voxdevFillPaused = true;
  let opened = false;
  const tabHas = () => Array.from(document.querySelectorAll('.tab')).some((t) => (t.textContent || '').includes(base));
  try {
    const workbench = document.querySelector('.monaco-workbench') || document.body;
    workbench.focus?.();
    for (const target of [document, document.body, workbench]) {
      try {
        target.dispatchEvent?.(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, composed: true, key: 'p', code: 'KeyP', ctrlKey: true, keyCode: 80, which: 80 }));
      } catch (_) {}
    }
    fire({ key: 'p', code: 'KeyP', ctrlKey: true, keyCode: 80, which: 80 });
    await sleep(450);
    let input = document.querySelector('.quick-input-widget input, .monaco-inputbox input, .quick-input-box input');
    for (let i = 0; i < 10 && !(input instanceof HTMLInputElement); i++) {
      await sleep(100);
      input = document.querySelector('.quick-input-widget input, .monaco-inputbox input, .quick-input-box input');
    }
    if (input instanceof HTMLInputElement) {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
      setter?.call(input, base);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.focus();
      await sleep(450);
      const picks = Array.from(document.querySelectorAll('.quick-input-list .monaco-list-row, .quick-input-widget .monaco-list-row'));
      const pick = picks.find((row) => {
        const label = (row.getAttribute('aria-label') || row.textContent || '').replace(/\\\\/g, '/');
        return label === base || label.endsWith('/' + base) || label.includes(base);
      }) || picks[0];
      if (pick) pick.click();
      else fire({ key: 'Enter', code: 'Enter', keyCode: 13, which: 13 });
      opened = true;
      await sleep(500);
    }

    if (!tabHas()) {
      const sidebar = document.querySelector('.part.sidebar');
      const sideView = Array.from(document.querySelectorAll('.split-view-view')).find((v) => v.querySelector(':scope > .part.sidebar'));
      for (const el of [sideView, sidebar]) {
        if (!(el instanceof HTMLElement)) continue;
        el.style.setProperty('position', 'fixed', 'important');
        el.style.setProperty('left', '-10000px', 'important');
        el.style.setProperty('top', '0px', 'important');
        el.style.setProperty('width', '320px', 'important');
        el.style.setProperty('height', '100vh', 'important');
        el.style.setProperty('display', 'block', 'important');
        el.style.setProperty('opacity', '0', 'important');
        el.style.setProperty('visibility', 'visible', 'important');
        el.style.setProperty('pointer-events', 'auto', 'important');
        el.style.setProperty('z-index', '99999', 'important');
      }
      await sleep(250);
      const rows = Array.from(document.querySelectorAll('.part.sidebar .monaco-list-row, .explorer-folders-view .monaco-list-row, .monaco-list-row'));
      const match = rows.find((r) => {
        const label = (r.getAttribute('aria-label') || r.textContent || '').replace(/\\\\/g, '/');
        return label === base || label.endsWith('/' + base) || label.includes(full) || label.endsWith(base);
      });
      if (match) {
        match.click();
        match.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, view: window }));
        opened = true;
        await sleep(500);
      }
    }
  } finally {
    window.__voxdevFillPaused = false;
    try { window.__voxdevFill?.(); } catch (_) {}
  }
  return {
    ok: opened || tabHas(),
    full,
    base,
    tabs: Array.from(document.querySelectorAll('.tabs-container .tab, .tab')).map((t) => (t.textContent || '').trim()),
    hasEditor: !!document.querySelector('.monaco-editor'),
    lines: Array.from(document.querySelectorAll('.view-line')).map((n) => n.textContent || '').join('\\n').slice(0, 120)
  };
})();
`
}
