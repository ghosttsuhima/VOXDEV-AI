import React, { useEffect, useRef, useState } from 'react'

interface WorkbenchEmbedProps {
  folderPath: string
  visible: boolean
  /** Absolute path of a file the VOXDEV Explorer wants opened in the engine editor. */
  openFilePath?: string | null
  onReady?: () => void
  onFailed?: (message: string) => void
}

type WebviewElement = HTMLElement & {
  src: string
  executeJavaScript: (code: string, userGesture?: boolean) => Promise<unknown>
  insertCSS: (css: string) => Promise<string>
  setZoomFactor?: (factor: number) => void
  setZoomLevel?: (level: number) => void
  getZoomFactor?: () => number
  addEventListener: HTMLElement['addEventListener']
  removeEventListener: HTMLElement['removeEventListener']
}

/** Open a workspace file via Quick Open (fallback: brief explorer reveal). */
function openFileScript(filePath: string): string {
  const full = JSON.stringify(filePath.replace(/\\/g, '/'))
  const base = JSON.stringify(filePath.replace(/\\/g, '/').split('/').pop() || filePath)
  return `
(async () => {
  const full = ${full};
  const base = ${base};
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const fire = (opts) => document.dispatchEvent(new KeyboardEvent('keydown', Object.assign({ bubbles: true, cancelable: true }, opts)));
  window.__voxdevFillPaused = true;
  let opened = false;
  const tabHas = () => Array.from(document.querySelectorAll('.tab')).some((t) => (t.textContent || '').includes(base));
  try {
    // Off-screen explorer activate (fixed) — never shrink the editor grid.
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
      match.scrollIntoView();
      match.click();
      match.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window }));
      match.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window }));
      match.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, view: window }));
      opened = true;
      await sleep(500);
    }

    if (!tabHas()) {
      const workbench = document.querySelector('.monaco-workbench') || document.body;
      workbench.focus?.();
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
        fire({ key: 'Escape', code: 'Escape', keyCode: 27, which: 27 });
      }
    }
  } finally {
    window.__voxdevFillPaused = false;
    try { window.__voxdevFill?.(); } catch (_) {}
  }
  return {
    ok: opened,
    tabs: Array.from(document.querySelectorAll('.tabs-container .tab, .tab')).map((t) => (t.textContent || '').trim()),
    hasEditor: !!document.querySelector('.monaco-editor'),
    lines: Array.from(document.querySelectorAll('.view-line')).map((n) => n.textContent || '').join('\\n').slice(0, 120)
  };
})();
`
}

const CHROME_BOOT_JS = `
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

/**
 * Full editor engine guest. Activity bar / sidebar stay hidden — VOXDEV Explorer
 * is the project panel; this surface is code-only.
 */
export const WorkbenchEmbed: React.FC<WorkbenchEmbedProps> = ({
  folderPath,
  visible,
  openFilePath,
  onReady,
  onFailed
}) => {
  const [status, setStatus] = useState('Starting VOXDEV editor engine…')
  const [error, setError] = useState<string | null>(null)
  const [url, setUrl] = useState<string | null>(null)
  const hostRef = useRef<HTMLDivElement | null>(null)
  const webviewRef = useRef<WebviewElement | null>(null)
  const startIdRef = useRef(0)
  const readyRef = useRef(false)
  const lastOpenedRef = useRef<string | null>(null)
  const openFilePathRef = useRef<string | null | undefined>(openFilePath)
  openFilePathRef.current = openFilePath

  const startEngine = async (path: string): Promise<void> => {
    const startId = ++startIdRef.current
    readyRef.current = false
    lastOpenedRef.current = null
    setError(null)
    setStatus('Starting VOXDEV editor engine…')
    setUrl(null)

    const api = window.electronAPI
    if (!api?.workbenchStart) {
      const message = 'Editor engine needs the Electron app.'
      setError(message)
      setStatus('')
      onFailed?.(message)
      return
    }

    try {
      const result = await api.workbenchStart({ folderPath: path })
      if (startId !== startIdRef.current) return
      if ('error' in result) {
        setError(result.error)
        setStatus('')
        onFailed?.(result.error)
        return
      }
      setUrl(result.url)
      setStatus('Loading editor…')
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      setError(message)
      setStatus('')
      onFailed?.(message)
    }
  }

  useEffect(() => {
    if (!folderPath || !visible) return
    void startEngine(folderPath)
    const timeout = window.setTimeout(() => {
      if (!readyRef.current) {
        const message = 'Editor engine timed out. Click Retry.'
        setError(message)
        setStatus('')
        onFailed?.(message)
      }
    }, 45000)
    return () => {
      startIdRef.current += 1
      window.clearTimeout(timeout)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [folderPath, visible])

  useEffect(() => {
    if (!url || !hostRef.current) return
    const host = hostRef.current
    host.innerHTML = ''

    const webview = document.createElement('webview') as unknown as WebviewElement
    webview.setAttribute('class', 'iwp-workbench-frame')
    webview.setAttribute('allowpopups', 'true')
    webview.setAttribute('webpreferences', 'contextIsolation=yes, javascript=yes')
    webview.style.width = '100%'
    webview.style.height = '100%'
    webview.style.display = 'flex'
    webview.src = url
    webviewRef.current = webview
    host.appendChild(webview as unknown as Node)

    const polish = async (): Promise<void> => {
      // Electron often boots the guest at zoomFactor 0.25. That makes Monaco lay out
      // in a fake oversized viewport, leaves a dead right gutter, and blacks out
      // buffers when opening files. Lock 1:1 and reload once so layout is correct.
      let priorZoom = 1
      try {
        priorZoom = webview.getZoomFactor?.() ?? 1
        webview.setZoomFactor?.(1)
        webview.setZoomLevel?.(0)
      } catch {
        /* ignore */
      }
      if (Math.abs(priorZoom - 1) > 0.05 && webview.dataset.voxZoomReloaded !== '1') {
        webview.dataset.voxZoomReloaded = '1'
        lastOpenedRef.current = null
        readyRef.current = false
        try {
          webview.setZoomFactor?.(1)
          webview.setZoomLevel?.(0)
        } catch {
          /* ignore */
        }
        const current = webview.src
        if (current) {
          webview.src = current
          return
        }
      }
      try {
        const css = (await window.electronAPI?.workbenchDebrandCss?.()) || ''
        if (css) await webview.insertCSS(css)
      } catch {
        /* ignore */
      }
      try {
        await webview.executeJavaScript(CHROME_BOOT_JS, true)
      } catch {
        /* ignore */
      }
      readyRef.current = true
      setStatus('')
      setError(null)
      onReady?.()
      const pendingOpen = openFilePathRef.current
      if (pendingOpen && lastOpenedRef.current !== pendingOpen) {
        lastOpenedRef.current = pendingOpen
        try {
          void webview.executeJavaScript(openFileScript(pendingOpen), true).catch(() => undefined)
        } catch {
          lastOpenedRef.current = null
        }
      }
      window.setTimeout(() => {
        try {
          webview.setZoomFactor?.(1)
          webview.setZoomLevel?.(0)
        } catch {
          /* ignore */
        }
      }, 400)
    }

    const onDomReady = (): void => {
      void polish()
    }
    const onStartLoading = (): void => {
      try {
        webview.setZoomFactor?.(1)
        webview.setZoomLevel?.(0)
      } catch {
        /* ignore */
      }
    }
    const onFail = (): void => {
      const message = 'Editor engine failed to load.'
      setError(message)
      setStatus('')
      onFailed?.(message)
    }

    webview.addEventListener('did-start-loading', onStartLoading)
    webview.addEventListener('dom-ready', onDomReady)
    webview.addEventListener('did-fail-load', onFail)

    return () => {
      webview.removeEventListener('did-start-loading', onStartLoading)
      webview.removeEventListener('dom-ready', onDomReady)
      webview.removeEventListener('did-fail-load', onFail)
      webviewRef.current = null
      host.innerHTML = ''
    }
  }, [url, onReady, onFailed])

  // VOXDEV Explorer → open file in engine editor center.
  useEffect(() => {
    if (!openFilePath) return
    if (lastOpenedRef.current === openFilePath) return
    const webview = webviewRef.current
    if (!webview || !readyRef.current) return
    if (typeof webview.executeJavaScript !== 'function') return
    lastOpenedRef.current = openFilePath
    try {
      void webview.executeJavaScript(openFileScript(openFilePath), true).catch(() => undefined)
    } catch {
      lastOpenedRef.current = null
    }
  }, [openFilePath, url, status])

  if (!visible) return null

  return (
    <div className="iwp-workbench-embed">
      {(status || error) && (
        <div className={`iwp-workbench-status ${error ? 'is-error' : ''}`}>
          {error ? (
            <>
              <div className="iwp-workbench-status__error">{error}</div>
              <button
                type="button"
                className="iwp-upgrade-btn"
                onClick={() => {
                  void startEngine(folderPath)
                }}
              >
                Retry editor engine
              </button>
            </>
          ) : (
            status
          )}
        </div>
      )}
      <div ref={hostRef} className="iwp-workbench-webview-host" style={{ position: 'absolute', inset: 0 }} />
    </div>
  )
}

export default WorkbenchEmbed
