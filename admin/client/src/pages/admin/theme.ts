export type AdminTheme = 'dark' | 'light' | 'midnight' | 'system'
export type ResolvedAdminTheme = 'dark' | 'light' | 'midnight'

const STORAGE_KEY = 'voxdev-admin-theme'

export const ADMIN_THEMES: Array<{ id: AdminTheme; label: string }> = [
  { id: 'dark', label: 'Dark' },
  { id: 'light', label: 'Light' },
  { id: 'midnight', label: 'Midnight' },
  { id: 'system', label: 'System' }
]

export function readAdminTheme(): AdminTheme {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw === 'dark' || raw === 'light' || raw === 'midnight' || raw === 'system') return raw
  } catch {
    /* private mode / blocked storage */
  }
  return 'dark'
}

export function resolveAdminTheme(theme: AdminTheme): ResolvedAdminTheme {
  if (theme !== 'system') return theme
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
}

export function applyAdminTheme(theme: AdminTheme): ResolvedAdminTheme {
  const resolved = resolveAdminTheme(theme)
  document.documentElement.dataset.adminTheme = resolved
  try {
    localStorage.setItem(STORAGE_KEY, theme)
  } catch {
    /* ignore */
  }
  return resolved
}

export function clearAdminTheme(): void {
  delete document.documentElement.dataset.adminTheme
}
