import { app } from 'electron'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import {
  DEFAULT_BACKEND_PREFS,
  normalizeBackendPrefs,
  type BackendPrefs,
  type UsageStats
} from '../../shared/appPrefs'

let cached: BackendPrefs | null = null

function dir(): string {
  const target = join(app.getPath('userData'), 'app-settings')
  if (!existsSync(target)) mkdirSync(target, { recursive: true })
  return target
}

function readJson<T>(name: string): T | null {
  try {
    return JSON.parse(readFileSync(join(dir(), name), 'utf8')) as T
  } catch {
    return null
  }
}

function writeJson(name: string, value: unknown): void {
  try {
    writeFileSync(join(dir(), name), JSON.stringify(value, null, 2), 'utf8')
  } catch (error) {
    console.error(`Could not save ${name}:`, error)
  }
}

export function getPrefs(): BackendPrefs {
  if (!cached) {
    try {
      cached = normalizeBackendPrefs(readJson('prefs.json') ?? DEFAULT_BACKEND_PREFS)
    } catch {
      return DEFAULT_BACKEND_PREFS
    }
  }
  return cached
}

export function savePrefs(raw: unknown): BackendPrefs {
  cached = normalizeBackendPrefs(raw)
  writeJson('prefs.json', cached)
  return cached
}

export type RestorableWindow = { folderName: string; folderPath: string }

export function readSessionWindows(): RestorableWindow[] {
  const list = readJson<RestorableWindow[]>('windows.json')
  return Array.isArray(list)
    ? list.filter((row) => row && typeof row.folderPath === 'string' && existsSync(row.folderPath))
    : []
}

export function saveSessionWindows(list: RestorableWindow[]): void {
  writeJson('windows.json', list.slice(0, 5))
}

function monthKey(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

function emptyUsage(): UsageStats {
  return { month: monthKey(), requests: 0, failed: 0, totalMs: 0, byModel: {}, byDay: {} }
}

export function readUsage(): UsageStats {
  const stored = readJson<UsageStats>('usage.json')
  if (!stored || stored.month !== monthKey()) return emptyUsage()
  return { ...emptyUsage(), ...stored }
}

export function resetUsage(): UsageStats {
  const next = emptyUsage()
  writeJson('usage.json', next)
  return next
}

export function recordUsage(model: string, ok: boolean, ms: number): void {
  const usage = readUsage()
  const day = String(new Date().getDate()).padStart(2, '0')
  usage.requests += 1
  if (!ok) usage.failed += 1
  usage.totalMs += Math.max(0, Math.round(ms))
  usage.byModel[model] = (usage.byModel[model] ?? 0) + 1
  usage.byDay[day] = (usage.byDay[day] ?? 0) + 1
  writeJson('usage.json', usage)
}

export function usageLimitReached(): boolean {
  const limit = getPrefs().monthlyLimit
  return limit > 0 && readUsage().requests >= limit
}
