import React, { useEffect, useRef, useState } from 'react'

interface WorkbenchEmbedProps {
  folderPath: string
  visible: boolean
  /** Absolute path of a file the VOXDEV Explorer wants opened in the engine editor. */
  openFilePath?: string | null
  /** Bumps on every Explorer click so the same path can reopen (e.g. README after index.js). */
  openSeq?: number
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

/**
 * Fast open on a warm workbench: reuse tab → hidden explorer row click → Quick Open.
 * No sidebar relocate, no full reload. Prefer the installed __voxdevOpenFile helper.
 */
function openFileScript(filePath: string): string {
  const full = JSON.stringify(filePath.replace(/\\/g, '/'))
  const base = JSON.stringify(filePath.replace(/\\/g, '/').split('/').pop() || filePath)
  return `
(async () => {
  if (typeof window.__voxdevOpenFile === 'function') {
    return await window.__voxdevOpenFile(${full}, ${base});
  }
  const full = ${full};
  const base = ${base};
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const fire = (opts) => document.dispatchEvent(new KeyboardEvent('keydown', Object.assign({ bubbles: true, cancelable: true, composed: true }, opts)));
  const labelOf = (el) => (el.getAttribute('aria-label') || el.textContent || '').replace(/\\\\/g, '/').trim();
  const matchesBase = (label) => {
    const leaf = (label.split(/[/\\\\]/).pop() || label).trim();
    return leaf === base || label === base || label.endsWith('/' + base) || label.endsWith('\\\\' + base);
  };
  const activeTabHas = () => {
    const active = document.querySelector('.tabs-container .tab.active, .tab.active');
    return !!(active && matchesBase(labelOf(active)));
  };
  const waitActive = async (ms = 600) => {
    const start = performance.now();
    while (performance.now() - start < ms) {
      if (activeTabHas()) return true;
      await sleep(25);
    }
    return activeTabHas();
  };
  const snap = () => ({
    ok: activeTabHas(),
    active: activeTabHas(),
    tabs: Array.from(document.querySelectorAll('.tabs-container .tab, .tab')).map((t) => (t.textContent || '').trim()),
    hasEditor: !!document.querySelector('.monaco-editor'),
    lines: Array.from(document.querySelectorAll('.view-line')).map((n) => n.textContent || '').join('\\n').slice(0, 160)
  });

  // 1) Reuse existing editor tab — instant switch, keep workbench warm.
  const existingTab = Array.from(document.querySelectorAll('.tabs-container .tab, .tab')).find((t) => matchesBase(labelOf(t)));
  if (existingTab) {
    existingTab.click();
    await waitActive(400);
    if (activeTabHas()) return snap();
  }

  // 2) Programmatic explorer row click works even while sidebar is collapsed/hidden.
  window.__voxdevFillPaused = true;
  try {
    const rows = Array.from(document.querySelectorAll('.monaco-list-row'));
    const match = rows.find((r) => matchesBase(labelOf(r)) || labelOf(r).includes(full));
    if (match) {
      match.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window, buttons: 1 }));
      match.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window, buttons: 1 }));
      match.click();
      match.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, view: window }));
      await waitActive(700);
      if (activeTabHas()) return snap();
    }

    // 3) Quick Open fallback (no wrong picks[0] — only exact base match or Enter).
    fire({ key: 'p', code: 'KeyP', ctrlKey: true, keyCode: 80, which: 80 });
    let input = null;
    for (let i = 0; i < 16; i++) {
      await sleep(40);
      input = document.querySelector('.quick-input-widget input, .monaco-inputbox input, .quick-input-box input');
      if (input instanceof HTMLInputElement) break;
    }
    if (input instanceof HTMLInputElement) {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
      setter?.call(input, base);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.focus();
      await sleep(120);
      const picks = Array.from(document.querySelectorAll('.quick-input-list .monaco-list-row, .quick-input-widget .monaco-list-row'));
      const pick = picks.find((row) => matchesBase(labelOf(row)));
      if (pick) pick.click();
      else fire({ key: 'Enter', code: 'Enter', keyCode: 13, which: 13 });
      await waitActive(800);
      fire({ key: 'Escape', code: 'Escape', keyCode: 27, which: 27 });
    }
  } finally {
    window.__voxdevFillPaused = false;
    try { window.__voxdevFill?.(); } catch (_) {}
  }
  return snap();
})();
`
}

const CHROME_BOOT_JS = `
(() => {
  if (window.__voxdevNativeFill3) {
    // Re-install open helper after HMR / re-polish without resetting fill.
  } else {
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
  }

  // Warm open helper — serialized so New File opens do not race.
  const openOne = async (full, base) => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const fire = (opts) => document.dispatchEvent(new KeyboardEvent('keydown', Object.assign({ bubbles: true, cancelable: true, composed: true }, opts)));
    const labelOf = (el) => (el.getAttribute('aria-label') || el.textContent || '').replace(/\\\\/g, '/').trim();
    const matchesBase = (label) => {
      const leaf = (label.split(/[/\\\\]/).pop() || label).trim();
      return leaf === base || label === base || label.endsWith('/' + base) || label.endsWith('\\\\' + base);
    };
    const activeTabHas = () => {
      const active = document.querySelector('.tabs-container .tab.active, .tab.active');
      return !!(active && matchesBase(labelOf(active)));
    };
    const waitActive = async (ms = 600) => {
      const start = performance.now();
      while (performance.now() - start < ms) {
        if (activeTabHas()) return true;
        await sleep(25);
      }
      return activeTabHas();
    };
    const snap = () => ({
      ok: activeTabHas(),
      active: activeTabHas(),
      tabs: Array.from(document.querySelectorAll('.tabs-container .tab, .tab')).map((t) => (t.textContent || '').trim()),
      hasEditor: !!document.querySelector('.monaco-editor'),
      lines: Array.from(document.querySelectorAll('.view-line')).map((n) => n.textContent || '').join('\\n').slice(0, 160)
    });

    const existingTab = Array.from(document.querySelectorAll('.tabs-container .tab, .tab')).find((t) => matchesBase(labelOf(t)));
    if (existingTab) {
      existingTab.click();
      await waitActive(400);
      if (activeTabHas()) return snap();
    }

    window.__voxdevFillPaused = true;
    try {
      // Retry — newly created files may appear in the guest explorer a moment later.
      let match = null;
      for (let attempt = 0; attempt < 12 && !match; attempt++) {
        const rows = Array.from(document.querySelectorAll('.monaco-list-row'));
        match = rows.find((r) => matchesBase(labelOf(r)) || labelOf(r).includes(full)) || null;
        if (!match) await sleep(100);
      }
      if (match) {
        match.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window, buttons: 1 }));
        match.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window, buttons: 1 }));
        match.click();
        match.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, view: window }));
        await waitActive(900);
        if (activeTabHas()) return snap();
      }

      fire({ key: 'p', code: 'KeyP', ctrlKey: true, keyCode: 80, which: 80 });
      let input = null;
      for (let i = 0; i < 16; i++) {
        await sleep(40);
        input = document.querySelector('.quick-input-widget input, .monaco-inputbox input, .quick-input-box input');
        if (input instanceof HTMLInputElement) break;
      }
      if (input instanceof HTMLInputElement) {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
        setter?.call(input, base);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.focus();
        await sleep(160);
        const picks = Array.from(document.querySelectorAll('.quick-input-list .monaco-list-row, .quick-input-widget .monaco-list-row'));
        const pick = picks.find((row) => matchesBase(labelOf(row)));
        if (pick) pick.click();
        else fire({ key: 'Enter', code: 'Enter', keyCode: 13, which: 13 });
        await waitActive(1000);
        fire({ key: 'Escape', code: 'Escape', keyCode: 27, which: 27 });
      }
    } finally {
      window.__voxdevFillPaused = false;
      try { window.__voxdevFill?.(); } catch (_) {}
    }
    return snap();
  };
  window.__voxdevOpenChain = window.__voxdevOpenChain || Promise.resolve();
  window.__voxdevOpenFile = (full, base) => {
    const run = window.__voxdevOpenChain.then(() => openOne(full, base));
    window.__voxdevOpenChain = run.catch(() => undefined);
    return run;
  };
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
  openSeq = 0,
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
  const openQueueRef = useRef<Promise<unknown>>(Promise.resolve())
  const openFilePathRef = useRef<string | null | undefined>(openFilePath)
  const openSeqRef = useRef(openSeq)
  const onReadyRef = useRef(onReady)
  const onFailedRef = useRef(onFailed)
  openFilePathRef.current = openFilePath
  openSeqRef.current = openSeq
  onReadyRef.current = onReady
  onFailedRef.current = onFailed

  const enqueueOpen = (webview: WebviewElement, filePath: string): void => {
    openQueueRef.current = openQueueRef.current
      .catch(() => undefined)
      .then(() => webview.executeJavaScript(openFileScript(filePath), true))
      .catch(() => {
        lastOpenedRef.current = null
      })
  }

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
      onFailedRef.current?.(message)
      return
    }

    try {
      const result = await api.workbenchStart({ folderPath: path })
      if (startId !== startIdRef.current) return
      if ('error' in result) {
        setError(result.error)
        setStatus('')
        onFailedRef.current?.(result.error)
        return
      }
      setUrl(result.url)
      setStatus('Loading editor…')
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      setError(message)
      setStatus('')
      onFailedRef.current?.(message)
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
        onFailedRef.current?.(message)
      }
    }, 45000)
    return () => {
      startIdRef.current += 1
      window.clearTimeout(timeout)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [folderPath, visible])

  // Create the guest webview once per engine URL — never tear it down on Explorer clicks.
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
      // Electron often boots the guest at zoomFactor 0.25. Lock 1:1 and reload once.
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
      onReadyRef.current?.()
      const pendingOpen = openFilePathRef.current
      const pendingKey = pendingOpen ? `${openSeqRef.current}:${pendingOpen}` : null
      if (pendingOpen && pendingKey && lastOpenedRef.current !== pendingKey) {
        lastOpenedRef.current = pendingKey
        enqueueOpen(webview, pendingOpen)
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
      onFailedRef.current?.(message)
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
  }, [url])

  // VOXDEV Explorer → open file in warm engine (openSeq forces same-path reopen).
  // Serialize opens so New File → open does not race with the previous switch.
  useEffect(() => {
    if (!openFilePath) return
    const key = `${openSeq}:${openFilePath}`
    if (lastOpenedRef.current === key) return
    const webview = webviewRef.current
    if (!webview || !readyRef.current) return
    if (typeof webview.executeJavaScript !== 'function') return
    lastOpenedRef.current = key
    enqueueOpen(webview, openFilePath)
  }, [openFilePath, openSeq])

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
