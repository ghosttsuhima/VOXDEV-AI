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

.monaco-workbench .part.editor {
  left: 0 !important;
  right: 0 !important;
  top: 0 !important;
  bottom: 0 !important;
  width: 100% !important;
}
`

/** Close engine side chrome on boot (sidebar may still paint before CSS). */
export const VOXDEV_WORKBENCH_BOOT_JS = `
(() => {
  if (window.__voxdevChromeBoot) return;
  window.__voxdevChromeBoot = true;
  const hide = () => {
    document.querySelectorAll(
      '.part.activitybar, .part.sidebar, .part.titlebar, .part.statusbar, .part.auxiliarybar, .part.panel, .editor-group-watermark, .chat-welcome-view, .interactive-session'
    ).forEach((el) => {
      try { el.style.setProperty('display', 'none', 'important'); } catch (_) {}
    });
  };
  hide();
  setTimeout(hide, 500);
  setTimeout(hide, 1500);
  setTimeout(hide, 4000);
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
