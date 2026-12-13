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

.monaco-workbench .split-view-view:has(.part.editor),
.monaco-workbench .split-view-view:has(> .part.editor),
.monaco-workbench .split-view-view:has(> .monaco-grid-branch-node),
.monaco-workbench .split-view-container,
.monaco-workbench .monaco-split-view2,
.monaco-workbench .monaco-grid-branch-node,
.monaco-workbench .part.editor,
div[id="workbench.parts.editor"],
.monaco-workbench .part.editor > .content,
.monaco-workbench .editor-group-container,
.monaco-workbench .editor-container,
.monaco-workbench .editor-instance,
.monaco-workbench .monaco-editor,
.monaco-workbench .overflow-guard {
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

.monaco-workbench .breadcrumbs-below-tabs,
.monaco-workbench .monaco-breadcrumbs-container {
  background: #1a1a1a !important;
  border: 0 !important;
  max-height: 22px;
}
`

/** Hide chrome, collapse ghost grid slots, keep editor filling the viewport. */
export const VOXDEV_WORKBENCH_BOOT_JS = `
(() => {
  if (window.__voxdevNativeFill) return;
  window.__voxdevNativeFill = true;
  const HIDE = '.part.activitybar, .part.sidebar, .part.titlebar, .part.statusbar, .part.auxiliarybar, .part.panel, .editor-group-watermark, .chat-welcome-view, .interactive-session, .monaco-sash';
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
  const fill = () => {
    document.querySelectorAll(HIDE).forEach(collapse);
    document.querySelectorAll('.split-view-view').forEach((view) => {
      if (!(view instanceof HTMLElement)) return;
      if (view.querySelector(CHROME_VIEW)) collapse(view);
    });
    const editor = document.querySelector('.part.editor');
    if (!editor) return;
    let el = editor;
    while (el && el !== document.body) {
      if (el.classList && (
        el.classList.contains('split-view-view') ||
        el.classList.contains('split-view-container') ||
        el.classList.contains('monaco-split-view2') ||
        el.classList.contains('monaco-grid-branch-node') ||
        el.classList.contains('monaco-scrollable-element') ||
        el.classList.contains('part')
      )) pin(el);
      el = el.parentElement;
    }
    document.querySelectorAll(
      '.part.editor > .content, .editor-group-container, .editor-container, .editor-instance, .monaco-editor, .overflow-guard'
    ).forEach(pin);
  };
  fill();
  let n = 0;
  const timer = setInterval(() => {
    fill();
    n += 1;
    if (n > 80) clearInterval(timer);
  }, 200);
  window.addEventListener('resize', fill);
  try {
    const root = document.querySelector('.monaco-workbench') || document.body;
    const mo = new MutationObserver(() => fill());
    mo.observe(root, { attributes: true, attributeFilter: ['style', 'class'], subtree: true, childList: true });
    setTimeout(() => mo.disconnect(), 20000);
  } catch (_) {}
})();
`

/** Open a workspace file inside the engine editor (called from VOXDEV Explorer). */
export function buildOpenFileScript(filePath: string): string {
  const escaped = JSON.stringify(filePath.replace(/\\/g, '/'))
  const base = JSON.stringify(filePath.replace(/\\/g, '/').split('/').pop() || filePath)
  return `
(() => {
  const full = ${escaped};
  const base = ${base};
  const fire = (opts) => document.dispatchEvent(new KeyboardEvent('keydown', Object.assign({ bubbles: true, cancelable: true }, opts)));
  // Quick Open by basename, then prefer exact path match.
  fire({ key: 'p', code: 'KeyP', ctrlKey: true });
  setTimeout(() => {
    const input = document.querySelector('.quick-input-widget input, .monaco-inputbox input');
    if (!input) return;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
    setter?.call(input, base);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    setTimeout(() => {
      fire({ key: 'Enter', code: 'Enter' });
    }, 250);
  }, 350);
  return { full, base };
})();
`
}
