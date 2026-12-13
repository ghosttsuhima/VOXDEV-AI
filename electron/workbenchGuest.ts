import { app, type WebContents } from 'electron'
import { VOXDEV_DEBRAND_CSS, VOXDEV_WORKBENCH_BOOT_JS } from './voxdevBranding'

function isWorkbenchGuest(url: string): boolean {
  return (
    /^https?:\/\/127\.0\.0\.1(?::\d+)?\//i.test(url) ||
    /^https?:\/\/localhost(?::\d+)?\//i.test(url)
  ) && /folder=/i.test(url)
}

async function polishGuest(contents: WebContents): Promise<void> {
  const url = contents.getURL()
  if (!isWorkbenchGuest(url)) return
  try {
    await contents.insertCSS(VOXDEV_DEBRAND_CSS)
  } catch {
    /* frame may have navigated away */
  }
  try {
    await contents.executeJavaScript(VOXDEV_WORKBENCH_BOOT_JS, true)
  } catch {
    /* ignore */
  }
}

/**
 * Whenever a code-server workbench document finishes loading (iframe guest),
 * scrub Copilot/chat chrome and open a real file so the center is not empty.
 */
export function installWorkbenchGuestHooks(): void {
  app.on('web-contents-created', (_event, contents) => {
    contents.on('did-finish-load', () => {
      void polishGuest(contents)
    })
    contents.on('did-navigate-in-page', () => {
      void polishGuest(contents)
    })
  })
}
