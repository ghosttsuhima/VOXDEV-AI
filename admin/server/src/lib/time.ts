import { env } from '../config/env'

const DAY_MS = 24 * 60 * 60 * 1000

/** Start of the current quota day (UTC instant) using QUOTA_DAY_UTC_OFFSET_MINUTES. */
export function startOfQuotaDay(now: Date = new Date()): Date {
  const offsetMs = env.QUOTA_DAY_UTC_OFFSET_MINUTES * 60 * 1000
  const local = now.getTime() + offsetMs
  const localMidnight = Math.floor(local / DAY_MS) * DAY_MS
  return new Date(localMidnight - offsetMs)
}

export function nextQuotaReset(now: Date = new Date()): Date {
  return new Date(startOfQuotaDay(now).getTime() + DAY_MS)
}

export function hoursAgo(hours: number, now: Date = new Date()): Date {
  return new Date(now.getTime() - hours * 60 * 60 * 1000)
}

/** YYYY-MM-DD in the quota timezone. */
export function quotaDayKey(date: Date): string {
  const shifted = new Date(date.getTime() + env.QUOTA_DAY_UTC_OFFSET_MINUTES * 60 * 1000)
  return shifted.toISOString().slice(0, 10)
}

export { DAY_MS }
