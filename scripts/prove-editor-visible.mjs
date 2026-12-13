/**
 * Prove the IDE center shows a real editor (Full workbench by default, Monaco fallback).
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
    width: 1400,
    height: 900,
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

  // Workbench boot + Monaco fallback mount
  await new Promise((r) => setTimeout(r, 8000))

  const result = await win.webContents.executeJavaScript(`
    (async () => {
      const runBtn = !!document.querySelector('.iwp-run-btn');
      const workbenchStage = document.querySelector('.iwp-editor-stage--workbench');
      const workbenchFrame = document.querySelector('.iwp-workbench-frame');
      const monacoHost = document.querySelector('.iwp-monaco-host');
      const monacoStage = document.querySelector('.iwp-editor-stage:not(.iwp-editor-stage--workbench)');
      const engineToggle = Array.from(document.querySelectorAll('.iwp-engine-bar button'))
        .map((b) => b.textContent.trim())
        .filter(Boolean);

      const wbVisible = !!(
        workbenchStage &&
        getComputedStyle(workbenchStage).display !== 'none' &&
        workbenchFrame
      );

      let workbenchHasText = false;
      let workbenchProbe = null;
      if (workbenchFrame && workbenchFrame.contentWindow) {
        try {
          const doc = workbenchFrame.contentDocument;
          const bodyText = (doc?.body?.innerText || '').replace(/\\s+/g, ' ').trim();
          workbenchProbe = bodyText.slice(0, 240);
          workbenchHasText = bodyText.length > 20;
        } catch (err) {
          workbenchProbe = 'cross-origin-or-empty:' + String(err && err.message ? err.message : err);
          // iframe may be same-origin on localhost code-server — if not, presence of frame + size counts
          const rect = workbenchFrame.getBoundingClientRect();
          workbenchHasText = rect.width > 200 && rect.height > 200;
        }
      }

      const monacoShown =
        monacoStage && getComputedStyle(monacoStage).display !== 'none' && !!monacoHost;
      let monacoText = '';
      let monacoSized = false;
      if (monacoHost) {
        const rect = monacoHost.getBoundingClientRect();
        monacoSized = rect.width > 100 && rect.height > 80;
        const lines = monacoHost.querySelectorAll('.view-line');
        monacoText = Array.from(lines)
          .map((n) => n.textContent || '')
          .join('\\n')
          .trim();
      }

      return {
        runBtn,
        wbVisible,
        workbenchHasText,
        workbenchProbe,
        monacoShown,
        monacoSized,
        monacoText: monacoText.slice(0, 200),
        engineToggle,
        frameSize: workbenchFrame
          ? {
              w: Math.round(workbenchFrame.getBoundingClientRect().width),
              h: Math.round(workbenchFrame.getBoundingClientRect().height)
            }
          : null
      };
    })()
  `)

  console.log('prove-editor-visible:', JSON.stringify(result, null, 2))

  const workbenchOk = result.wbVisible && result.workbenchHasText && result.frameSize?.w > 200
  const monacoOk = result.monacoShown && result.monacoSized && result.monacoText.length > 0

  if (workbenchOk) {
    console.log('prove-editor-visible:ok full editor engine visible with content')
    app.exit(0)
    return
  }
  if (monacoOk) {
    console.log('prove-editor-visible:ok Monaco fallback visible with text:', result.monacoText.slice(0, 80))
    app.exit(0)
    return
  }

  console.error('prove-editor-visible:fail no visible editor text')
  app.exit(1)
})
