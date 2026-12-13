import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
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

/** Default workbench settings so stock VS chrome stays hidden inside VOXDEV layout. */
export const VOXDEV_WORKBENCH_SETTINGS: Record<string, unknown> = {
  'workbench.startupEditor': 'none',
  'workbench.welcomePage.walkthroughs.openOnInstall': false,
  'workbench.tips.enabled': false,
  'workbench.activityBar.location': 'hidden',
  'workbench.statusBar.visible': false,
  'window.menuBarVisibility': 'hidden',
  'window.titleBarStyle': 'native',
  'workbench.sideBar.location': 'left',
  'workbench.layoutControl.enabled': false,
  'workbench.editor.showTabs': 'multiple',
  'chat.commandCenter.enabled': false,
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

  if (product.nameLong === 'VOXDEV AI' && product.nameShort === 'VOXDEV') {
    return
  }

  // Backup once
  const backupPath = `${productPath}.voxdev-bak`
  if (!existsSync(backupPath)) {
    writeFileSync(backupPath, JSON.stringify(product, null, 2), 'utf8')
  }

  Object.assign(product, PRODUCT_PATCH)
  // Drop marketing / release-notes pointers that surface VS / Coder copy.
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

  const merged = { ...existing, ...VOXDEV_WORKBENCH_SETTINGS }
  writeFileSync(settingsPath, JSON.stringify(merged, null, 2), 'utf8')
}

/** CSS injected into the workbench webview to scrub stock chrome + marketing UI. */
export const VOXDEV_DEBRAND_CSS = `
/* VOXDEV owns outer chrome — hide engine activity bar / sidebar / title / status / aux */
.monaco-workbench .part.activitybar,
.monaco-workbench .part.sidebar,
.monaco-workbench .part.auxiliarybar,
.monaco-workbench .part.titlebar,
.monaco-workbench .part.statusbar,
.monaco-workbench .part.banner {
  display: none !important;
  width: 0 !important;
  min-width: 0 !important;
  height: 0 !important;
}
/* Keep editor grid; optional panel stays available via engine commands if needed */
.gettingStartedContainer,
.gettingStartedCategoriesContainer,
.monaco-workbench .part.editor > .content .welcomePage,
.monaco-workbench .part.editor > .content .gettingStartedContainer,
.monaco-workbench .codicon-vscode-product,
.monaco-workbench .codicon-code-oss-product,
[aria-label*="Deploy code-server" i],
[aria-label*="Visual Studio Code" i],
[aria-label*="Get Started with VS" i],
[title*="Deploy code-server" i],
[title*="Visual Studio Code" i],
a[href*="coder.com"],
a[href*="code.visualstudio.com"],
a[href*="aka.ms/vscode"] {
  display: none !important;
}
`
