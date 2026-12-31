import { getSerperApiKey } from '../../ai-settings/store'
import { getPrefs } from '../../appSettings/store'
import { abortSignal } from './taskAbort'
import { clientWebSearch } from './clientSearch'

const SERPER_URL = 'https://google.serper.dev/search'
const MAX_QUERY = 300
const MAX_RESULTS = 8

export type WebHit = {
  title: string
  link: string
  snippet: string
}

const SEARCH_ASK =
  /\b(search|google|web|internet|online|browse|latest|news|today|aaj|abhi|current|price|weather|mausam|score|headline|khabar|dhoondo|dhundo|pata karo|check karo)\b/i

export function needsWebSearch(question: string): boolean {
  const text = question.trim()
  if (!text || !getPrefs().webSearch) return false
  if (/^(hi|hello|hey|namaste|thanks|thank you|ok|okay)\b/i.test(text) && text.length < 40) return false
  return SEARCH_ASK.test(text)
}

function asHit(value: unknown): WebHit | null {
  if (!value || typeof value !== 'object') return null
  const row = value as Record<string, unknown>
  const title = typeof row.title === 'string' ? row.title.trim() : ''
  const link = typeof row.link === 'string' ? row.link.trim() : ''
  const snippet = typeof row.snippet === 'string' ? row.snippet.trim() : ''
  if (!title && !link) return null
  return { title: title || link, link, snippet }
}

export function formatWebHits(query: string, hits: WebHit[]): string {
  if (!hits.length) return `No web results for: ${query}`
  return hits
    .map((hit, index) => {
      const lines = [`${index + 1}. ${hit.title}`]
      if (hit.link) lines.push(hit.link)
      if (hit.snippet) lines.push(hit.snippet)
      return lines.join('\n')
    })
    .join('\n\n')
}

async function serperSearch(query: string): Promise<WebHit[]> {
  const apiKey = getSerperApiKey()
  if (!apiKey) {
    throw new Error('Serper API key not set. Save it in Add API key, or put SERPER_API_KEY in .env.')
  }
  const timeout = AbortSignal.timeout(20000)
  const parent = abortSignal()
  const signal = parent ? AbortSignal.any([parent, timeout]) : timeout
  const res = await fetch(SERPER_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'X-API-KEY': apiKey
    },
    body: JSON.stringify({ q: query, gl: 'in' }),
    signal
  })
  const raw = await res.text()
  let data: Record<string, unknown> = {}
  try {
    data = JSON.parse(raw) as Record<string, unknown>
  } catch {
    throw new Error(`Serper bad response ${res.status}`)
  }
  if (!res.ok) {
    const message =
      data.message && typeof data.message === 'string'
        ? data.message
        : data.error && typeof data.error === 'string'
          ? data.error
          : `Serper error ${res.status}`
    throw new Error(message)
  }
  const organic = Array.isArray(data.organic) ? data.organic : []
  return organic.map(asHit).filter((hit): hit is WebHit => Boolean(hit)).slice(0, MAX_RESULTS)
}

export async function googleSearch(query: string): Promise<WebHit[]> {
  const q = query.trim().slice(0, MAX_QUERY)
  if (!getPrefs().webSearch) throw new Error('Web Search Tool is turned off in Settings.')
  if (!q) throw new Error('Search query is empty.')
  try {
    const hits = await clientWebSearch(q)
    if (hits.length) return hits
    if (getSerperApiKey()) return serperSearch(q)
    return hits
  } catch (error) {
    if (getSerperApiKey()) return serperSearch(q)
    throw error
  }
}

export async function webSearchText(query: string): Promise<string> {
  const hits = await googleSearch(query)
  return formatWebHits(query.trim(), hits)
}
