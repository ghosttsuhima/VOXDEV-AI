/**
 * Hard proof: IDE window defaults to Monaco with an open file (not blank workbench pane).
 * Run while `npm run dev` is up, or pass ELECTRON_RENDERER_URL.
 */
import { app, BrowserWindow } from 'electron'
import { join } from 'node:path'
import { existsSync } from 'node:fs'

const folder = 'C:\\Projects\\inventory-management'
const renderer =
  process.env.ELECTRON_RENDERER_URL ||
  process.env.VITE_DEV_SERVER_URL ||
  'http://localhost:5173'

app.whenReady().then(async () => {
  const preload = join(process.cwd(), 'out', 'preload', 'preload.js')
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    show: false,
    webPreferences: {
      preload: existsSync(preload) ? preload : undefined,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true
    }
  })

  const url = `${renderer}/?view=ide&folder=${encodeURIComponent('inventory-management')}&path=${encodeURIComponent(folder)}`
  await win.loadURL(url)

  // Wait for React + auto-open
  await new Promise((r) => setTimeout(r, 5000))

  const result = await win.webContents.executeJavaScript(`
    (() => {
      const monaco = !!document.querySelector('.iwp-monaco-host, .monaco-editor, .iwp-code-editor textarea');
      const tab = Array.from(document.querySelectorAll('.iwp-editor-tab button')).map(b => b.textContent.trim());
      const engineBar = document.querySelector('.iwp-engine-bar span')?.textContent?.trim() || '';
      const workbenchFrame = !!document.querySelector('.iwp-workbench-frame');
      const blankWorkbenchOnly = engineBar.includes('VOXDEV Editor') && !monaco && !!document.querySelector('.iwp-workbench-embed') && !document.querySelector('.iwp-monaco-host');
      const bodyText = document.body?.innerText?.slice(0, 200) || '';
      return { monaco, tab, engineBar, workbenchFrame, blankWorkbenchOnly, bodyText };
    })()
  `)

  console.log('prove-monaco-visible:', JSON.stringify(result))

  const ok = result.monaco && !result.blankWorkbenchOnly && Array.isArray(result.tab) && result.tab.length > 0
  if (!ok) {
    console.error('prove-monaco-visible:fail center still blank or no Monaco')
    app.exit(1)
    return
  }
  console.log('prove-monaco-visible:ok editable Monaco with open tab')
  app.exit(0)
})
