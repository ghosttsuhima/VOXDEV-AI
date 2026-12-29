import { existsSync, readdirSync, statSync } from 'fs'
import { homedir } from 'os'
import { dirname, join } from 'path'

const SKIP = new Set(['$recycle.bin', 'system volume information', 'node_modules', '.git'])

const STOP = new Set([
  'folder',
  'file',
  'create',
  'banao',
  'bana',
  'andar',
  'mein',
  'mere',
  'mera',
  'laptop',
  'system',
  'path',
  'this',
  'that',
  'ek',
  'aur',
  'karo',
  'krdo',
  'read',
  'write',
  'note',
  'notes',
  'delete',
  'hatao',
  'hata',
  'remove',
  'mitao',
  'na',
  'nahi',
  'nhi',
  'naam',
  'name'
])

function peelExisting(raw: string): string | null {
  let path = raw.trim().replace(/^["'`<]+/, '').replace(/["'`>,.;!?)]+$/g, '')
  while (path.length > 3) {
    if (existsSync(path)) return path
    const next = path.replace(/\s+\S+$/, '')
    if (next === path) break
    path = next
  }
  return null
}

function absoluteDirectory(question: string): string | null {
  const patterns = [/[A-Za-z]:\\[^\r\n"']+/g, /[A-Za-z]:\/[^\r\n"']+/g]
  for (const pattern of patterns) {
    for (const match of question.matchAll(pattern)) {
      const existing = peelExisting(match[0])
      if (!existing) continue
      const info = statSync(existing)
      return info.isDirectory() ? existing : dirname(existing)
    }
  }
  return null
}

/** Desktop, Documents, Downloads, Pictures, Music, or Videos from words. */
export function placeFolder(question: string): string | null {
  const text = question.toLowerCase()
  const home = homedir()
  const places: Array<{ pattern: RegExp; dirs: string[] }> = [
    { pattern: /\bdesktop\b/, dirs: [join(home, 'Desktop'), join(home, 'OneDrive', 'Desktop')] },
    { pattern: /\b(documents|docs)\b/, dirs: [join(home, 'Documents'), join(home, 'OneDrive', 'Documents')] },
    { pattern: /\bdownloads\b/, dirs: [join(home, 'Downloads'), join(home, 'OneDrive', 'Downloads')] },
    { pattern: /\bpictures\b/, dirs: [join(home, 'Pictures'), join(home, 'OneDrive', 'Pictures')] },
    { pattern: /\bmusic\b/, dirs: [join(home, 'Music'), join(home, 'OneDrive', 'Music')] },
    { pattern: /\bvideos\b/, dirs: [join(home, 'Videos'), join(home, 'OneDrive', 'Videos')] }
  ]
  for (const place of places) {
    if (!place.pattern.test(text)) continue
    const found = place.dirs.find((dir) => existsSync(dir))
    if (found) return found
  }
  return null
}

function folderHint(question: string): string | null {
  const patterns = [
    /\bfolder\s+["']?([A-Za-z0-9_-]{2,40})["']?/i,
    /\b([A-Za-z0-9_-]{2,40})\s+folder\b/i,
    /\b([A-Za-z0-9_-]{2,40})\s+(?:mein|me|mai|par|pe|andr|andar|main)\b/i
  ]
  for (const pattern of patterns) {
    const name = question.match(pattern)?.[1]
    if (!name || STOP.has(name.toLowerCase())) continue
    return name
  }
  return null
}

function drives(): string[] {
  return 'CDEFGHIJKLMNOPQRSTUVWXYZ'
    .split('')
    .map((letter) => `${letter}:\\`)
    .filter((dir) => existsSync(dir))
}

function findFoldersByName(name: string): string[] {
  const wanted = name.toLowerCase()
  const found: string[] = []
  const seen = new Set<string>()
  let visited = 0

  const walk = (dir: string, depth: number, maxDepth: number): void => {
    if (found.length >= 6 || visited >= 3000 || depth > maxDepth) return
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (found.length >= 6 || visited >= 3000) return
      if (!entry.isDirectory()) continue
      if (SKIP.has(entry.name.toLowerCase())) continue
      visited += 1
      const full = join(dir, entry.name)
      if (entry.name.toLowerCase() === wanted && !seen.has(full.toLowerCase())) {
        seen.add(full.toLowerCase())
        found.push(full)
      }
      if (depth < maxDepth) walk(full, depth + 1, maxDepth)
    }
  }

  const home = homedir()
  const deep = [home, 'C:\\Projects', 'D:\\', 'E:\\'].filter((dir) => existsSync(dir))
  for (const start of deep) walk(start, 0, 5)
  for (const start of drives()) walk(start, 0, 2)
  return found
}

export type TaskFolder = { dir: string } | { choices: string[] }

/** A path or folder name anywhere on this PC, outside the project included. */
export function resolveTaskFolder(question: string): TaskFolder | null {
  const absolute = absoluteDirectory(question)
  if (absolute) return { dir: absolute }
  const known = placeFolder(question)
  if (known) return { dir: known }
  const hint = folderHint(question)
  if (!hint) return null
  const matches = findFoldersByName(hint)
  if (matches.length === 1) return { dir: matches[0] }
  if (matches.length > 1) return { choices: matches }
  return null
}
