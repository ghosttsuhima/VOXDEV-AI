import { BrowserWindow } from 'electron'
import { search, SafeSearchType } from 'duck-duck-scrape'
import { abortSignal, throwIfAborted } from './taskAbort'

export type ClientHit = {
  title: string
  link: string
  snippet: string
}

const MAX_RESULTS = 8
const SEARCH_TIMEOUT_MS = 20000
const SEARCH_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

function cleanText(value: string): string {
  return value.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
}

function decodeDuckLink(raw: string): string {
  const href = raw.trim()
  if (!href) return ''
  try {
    const url = new URL(href, 'https://duckduckgo.com')
    const target = url.searchParams.get('uddg')
    if (target) return decodeURIComponent(target)
    return url.toString()
  } catch {
    return href
  }
}

function asHit(title: string, link: string, snippet: string): ClientHit | null {
  const cleanTitle = cleanText(title)
  const cleanLink = decodeDuckLink(link)
  const cleanSnippet = cleanText(snippet)
  if (!cleanTitle && !cleanLink) return null
  return {
    title: cleanTitle || cleanLink,
    link: cleanLink,
    snippet: cleanSnippet
  }
}

function withTimeout<T>(work: Promise<T>, label: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out`)), SEARCH_TIMEOUT_MS)
    const parent = abortSignal()
    const onAbort = (): void => {
      clearTimeout(timer)
      reject(new Error('Stopped.'))
    }
    parent?.addEventListener('abort', onAbort, { once: true })
    work.then(
      (value) => {
        clearTimeout(timer)
        parent?.removeEventListener('abort', onAbort)
        resolve(value)
      },
      (error) => {
        clearTimeout(timer)
        parent?.removeEventListener('abort', onAbort)
        reject(error)
      }
    )
  })
}

async function searchWithDuckDuckScrape(query: string): Promise<ClientHit[]> {
  const result = await withTimeout(
    search(query, {
      safeSearch: SafeSearchType.MODERATE,
      locale: 'en-us',
      region: 'in-en'
    }),
    'DuckDuckGo scrape'
  )
  return result.results
    .map((row) => asHit(row.title, row.url, row.rawDescription || row.description))
    .filter((hit): hit is ClientHit => Boolean(hit))
    .slice(0, MAX_RESULTS)
}

const EXTRACT_RESULTS = `(() => {
  const pick = (row, titleSel, snippetSel) => {
    const link = row.querySelector(titleSel)
    const snippet = row.querySelector(snippetSel)
    return {
      title: (link && link.textContent) || '',
      link: (link && (link.href || link.getAttribute('href'))) || '',
      snippet: (snippet && snippet.textContent) || ''
    }
  }
  const modern = Array.from(document.querySelectorAll('article[data-testid="result"]'))
  if (modern.length) {
    return modern.slice(0, 8).map((row) =>
      pick(row, 'a[data-testid="result-title-a"]', '[data-result="snippet"]')
    )
  }
  const classic = Array.from(document.querySelectorAll('.result, .web-result'))
  return classic.slice(0, 8).map((row) =>
    pick(row, 'a.result__a, a.result-link', '.result__snippet, .result-snippet')
  ).filter((row) => row.title || row.link)
})()`

async function waitForHits(win: BrowserWindow): Promise<ClientHit[]> {
  const deadline = Date.now() + 8000
  while (Date.now() < deadline) {
    throwIfAborted()
    if (win.isDestroyed()) return []
    const rows = (await win.webContents.executeJavaScript(EXTRACT_RESULTS, true)) as Array<{
      title?: string
      link?: string
      snippet?: string
    }>
    const hits = rows
      .map((row) => asHit(row.title || '', row.link || '', row.snippet || ''))
      .filter((hit): hit is ClientHit => Boolean(hit))
      .filter((hit) => !/duckduckgo\.com/i.test(hit.link))
      .slice(0, MAX_RESULTS)
    if (hits.length) return hits
    await new Promise((resolve) => setTimeout(resolve, 400))
  }
  return []
}

async function searchWithHiddenWindow(query: string): Promise<ClientHit[]> {
  throwIfAborted()
  const win = new BrowserWindow({
    show: false,
    width: 1280,
    height: 900,
    skipTaskbar: true,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      javascript: true,
      partition: 'voxdev-web-search'
    }
  })
  const parent = abortSignal()
  const onAbort = (): void => {
    if (!win.isDestroyed()) win.destroy()
  }
  parent?.addEventListener('abort', onAbort, { once: true })
  try {
    win.webContents.setUserAgent(SEARCH_UA)
    const pages = [
      `https://duckduckgo.com/?q=${encodeURIComponent(query)}&ia=web`,
      `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`
    ]
    for (const url of pages) {
      throwIfAborted()
      await withTimeout(win.loadURL(url), 'Hidden search window')
      const hits = await waitForHits(win)
      if (hits.length) return hits
    }
    return []
  } finally {
    parent?.removeEventListener('abort', onAbort)
    if (!win.isDestroyed()) win.destroy()
  }
}

/** Electron client-side search: duck-duck-scrape first, then a hidden BrowserWindow. */
export async function clientWebSearch(query: string): Promise<ClientHit[]> {
  throwIfAborted()
  let scrapeError = ''
  try {
    const hits = await searchWithDuckDuckScrape(query)
    if (hits.length) return hits
    scrapeError = 'DuckDuckGo scrape returned no results'
  } catch (error) {
    scrapeError = error instanceof Error ? error.message : String(error)
  }
  try {
    const hits = await searchWithHiddenWindow(query)
    if (hits.length) return hits
    throw new Error('Hidden BrowserWindow returned no results')
  } catch (error) {
    const windowError = error instanceof Error ? error.message : String(error)
    throw new Error(`Client-side search failed. Scrape: ${scrapeError}. Window: ${windowError}`)
  }
}
