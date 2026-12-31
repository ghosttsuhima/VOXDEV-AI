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

function notifyHostRun(contents: WebContents): void {
  const host =
    (contents as WebContents & { hostWebContents?: WebContents }).hostWebContents ||
    contents
  try {
    host.send('ide:run-active-file')
  } catch {
    /* host may be gone */
  }
}

/**
 * Whenever a code-server workbench document finishes loading (iframe guest),
 * scrub Copilot/chat chrome and open a real file so the center is not empty.
 * Also forward F5 / Ctrl+F5 from the guest to the VOXDEV host Run handler.
 */
export function installWorkbenchGuestHooks(): void {
  app.on('web-contents-created', (_event, contents) => {
    contents.on('did-finish-load', () => {
      void polishGuest(contents)
    })
    contents.on('did-navigate-in-page', () => {
      void polishGuest(contents)
    })
    contents.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown') return
      const host = (contents as WebContents & { hostWebContents?: WebContents }).hostWebContents
      if (host && (input.control || input.meta) && !input.alt) {
        const key = input.key.toLowerCase()
        if ((key === ',' && !input.shift) || (key === 'j' && input.shift)) {
          event.preventDefault()
          if (!host.isDestroyed()) host.send('settings:open', {})
          return
        }
      }
      if (input.key !== 'F5') return
      const url = contents.getURL()
      if (!isWorkbenchGuest(url)) return
      // Steal F5 from the engine so VOXDEV host Run executes the active file.
      event.preventDefault()
      notifyHostRun(contents)
    })
  })
}
