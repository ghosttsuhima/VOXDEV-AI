import { realpath, readdir, readFile, stat, mkdir, writeFile, rm } from 'fs/promises'
import { homedir } from 'os'
import { basename, dirname, join, resolve, sep } from 'path'
import { getPrefs } from '../../appSettings/store'
import { approveDelete, approveWrite, formatAgentEdit, isIgnored, readBlockReason } from './policy'

export const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'out', '.voxdev'])
const READ_LIMIT = 100_000
const LIST_LIMIT = 200
const SEARCH_MATCHES = 40

export class ToolError extends Error {}

function assertReadable(root: string, full: string): void {
  const reason = readBlockReason(full, root)
  if (reason) throw new ToolError(reason)
}

function normalize(value: string): string {
  return process.platform === 'win32' ? value.toLowerCase() : value
}

function insideRoot(root: string, full: string): boolean {
  const base = normalize(root)
  const target = normalize(full)
  return target === base || target.startsWith(base.endsWith(sep) ? base : base + sep)
}

function isSecret(filePath: string): boolean {
  const name = basename(filePath)
  if (/^\.env(\.|$)|credentials\.json$|secrets\.json$|(^|\/|\\)id_(rsa|dsa|ed25519)$/i.test(name)) {
    return true
  }
  return /\.(pem|key|pfx|p12)$/i.test(name)
}

function skippedSegment(filePath: string): boolean {
  return filePath.split(/[\\/]/).some((part) => SKIP_DIRS.has(part))
}

function driveRoot(filePath: string): boolean {
  return /^[A-Za-z]:\\?$/.test(filePath)
}

/** A named path on this PC is allowed. Secrets and a bare drive root are not. */
function assertAllowed(rootReal: string, full: string): void {
  if (isSecret(full) || driveRoot(full)) {
    throw new ToolError('Yeh path allowed nahi.')
  }
  if (!insideRoot(rootReal, full)) return
  if (skippedSegment(full.slice(rootReal.length))) throw new ToolError('Yeh folder tools ke liye band hai.')
}

/** Relative paths stay in the opened folder. A full path anywhere else on this PC is allowed. Secrets and a bare drive root are not. */
export async function resolveInside(root: string, relPath: string): Promise<string> {
  if (!root.trim()) throw new ToolError('Pehle koi folder kholo.')
  const rootReal = await realpath(root)
  const requested = (relPath || '.').replace(/\0/g, '').trim() || '.'
  const target = resolve(rootReal, requested)
  try {
    const full = await realpath(target)
    assertAllowed(rootReal, full)
    return full
  } catch (error) {
    if (error instanceof ToolError) throw error
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw new ToolError('Path resolve nahi hua.')
  }

  const missing: string[] = []
  let current = target
  while (current !== dirname(current)) {
    try {
      const existing = await realpath(current)
      const info = await stat(existing)
      if (!info.isDirectory()) throw new ToolError('Path resolve nahi hua.')
      const full = join(existing, ...missing)
      assertAllowed(rootReal, full)
      return full
    } catch (error) {
      if (error instanceof ToolError) throw error
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw new ToolError('Path resolve nahi hua.')
      missing.unshift(basename(current))
      current = dirname(current)
    }
  }
  throw new ToolError('Path resolve nahi hua.')
}

export async function listFiles(root: string, relPath = '.'): Promise<string> {
  const full = await resolveInside(root, relPath || '.')
  assertReadable(root, full)
  const info = await stat(full)
  if (!info.isDirectory()) throw new ToolError('Yeh folder nahi hai.')
  const entries = await readdir(full, { withFileTypes: true })
  const lines: string[] = []
  for (const entry of entries) {
    if (lines.length >= LIST_LIMIT) {
      lines.push(`… ${entries.length - LIST_LIMIT} aur`)
      break
    }
    if (isIgnored(root, join(full, entry.name))) continue
    if (entry.isSymbolicLink()) {
      try {
        await resolveInside(root, join(relPath || '.', entry.name))
      } catch {
        continue
      }
    }
    lines.push(`${entry.isDirectory() ? 'dir' : 'file'} ${entry.name}`)
  }
  return lines.join('\n') || '(empty)'
}

export async function readTextFile(root: string, relPath: string): Promise<string> {
  if (!relPath.trim()) throw new ToolError('path zaroori hai.')
  const full = await resolveInside(root, relPath)
  assertReadable(root, full)
  const info = await stat(full)
  if (!info.isFile()) throw new ToolError('Yeh file nahi hai.')
  const raw = await readFile(full)
  if (raw.includes(0)) throw new ToolError('Binary file skip.')
  const text = raw.toString('utf8')
  if (text.length <= READ_LIMIT) return text
  return `${text.slice(0, READ_LIMIT)}\n… truncated`
}

export async function searchFiles(root: string, query: string, relPath = '.'): Promise<string> {
  const needle = query.trim()
  if (needle.length < 2) throw new ToolError('Search kam se kam 2 characters ka ho.')
  const start = await resolveInside(root, relPath || '.')
  assertReadable(root, start)
  const SEARCH_FILES = getPrefs().searchFileLimit
  const rootReal = await realpath(root)
  const matches: string[] = []
  let seen = 0

  async function walk(dir: string): Promise<void> {
    if (matches.length >= SEARCH_MATCHES || seen >= SEARCH_FILES) return
    const entries = await readdir(dir, { withFileTypes: true })
    for (const entry of entries) {
      if (matches.length >= SEARCH_MATCHES || seen >= SEARCH_FILES) return
      const full = join(dir, entry.name)
      if (isIgnored(root, full)) continue
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue
        await walk(full)
        continue
      }
      if (!entry.isFile()) continue
      seen += 1
      let raw: Buffer
      let safe = full
      try {
        safe = await resolveInside(root, full)
        const info = await stat(safe)
        if (info.size > 200_000) continue
        raw = await readFile(safe)
      } catch {
        continue
      }
      if (raw.includes(0)) continue
      const text = raw.toString('utf8')
      const lines = text.split(/\r?\n/)
      for (let i = 0; i < lines.length; i++) {
        if (!lines[i].includes(needle)) continue
        const rel = safe.slice(rootReal.length + 1)
        matches.push(`${rel}:${i + 1}: ${lines[i].trim().slice(0, 200)}`)
        if (matches.length >= SEARCH_MATCHES) return
      }
    }
  }

  const info = await stat(start)
  if (info.isDirectory()) await walk(start)
  else return readTextFile(root, relPath)
  return matches.join('\n') || '(no matches)'
}

/** Does not write. The caller must wait for the user to approve. */
export async function planWrite(
  root: string,
  relPath: string,
  content: string
): Promise<{ path: string; original: string; content: string }> {
  if (!relPath.trim()) throw new ToolError('path zaroori hai.')
  const full = await resolveInside(root, relPath)
  let original = ''
  try {
    const info = await stat(full)
    if (info.isDirectory()) throw new ToolError('Folder par write nahi ho sakta.')
    if (info.size > 1_000_000) throw new ToolError('File bahut badi hai.')
    original = (await readFile(full)).toString('utf8')
  } catch (error) {
    if (error instanceof ToolError) throw error
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw new ToolError('File padhi nahi gayi.')
  }
  return { path: full, original, content: formatAgentEdit(full, content) }
}

function samePath(left: string, right: string): boolean {
  const a = process.platform === 'win32' ? left.toLowerCase() : left
  const b = process.platform === 'win32' ? right.toLowerCase() : right
  return a === b
}

function protectedDelete(full: string, extra: string[]): boolean {
  const trimmed = full.replace(/[\\/]+$/, '')
  if (driveRoot(trimmed) || /^[A-Za-z]:\\(windows|program files( \(x86\))?|programdata)$/i.test(trimmed)) {
    return true
  }
  const home = homedir()
  const roots = [
    home,
    join(home, 'Desktop'),
    join(home, 'Documents'),
    join(home, 'Downloads'),
    join(home, 'Pictures'),
    join(home, 'Music'),
    join(home, 'Videos'),
    join(home, 'OneDrive'),
    join(home, 'OneDrive', 'Desktop'),
    join(home, 'OneDrive', 'Documents'),
    join(home, 'OneDrive', 'Downloads'),
    ...extra
  ]
  return roots.some((dir) => samePath(full, dir))
}

/** Deletes a file or folder inside root. "." deletes the task folder itself. */
export async function deleteAllowed(root: string, relPath: string, extraProtected: string[] = []): Promise<string> {
  const requested = relPath.trim() || '.'
  const full = requested === '.' ? await realpath(root) : await resolveInside(root, requested)
  if (protectedDelete(full, extraProtected) || isSecret(full)) {
    throw new ToolError('Yeh path delete allowed nahi.')
  }
  await stat(full)
  await approveDelete(root, full)
  await rm(full, { recursive: true, force: false })
  return `Deleted ${full}`
}

/** Creates one folder at the path the user named, including outside the project. */
export async function createFolder(root: string, relPath: string): Promise<string> {
  const requested = relPath.trim()
  if (!requested || requested === '.') throw new ToolError('Folder ka naam do.')
  const full = await resolveInside(root, requested)
  try {
    const info = await stat(full)
    if (info.isDirectory()) return `Already exists: ${full}`
    throw new ToolError('Yahan folder nahi ban sakta.')
  } catch (error) {
    if (error instanceof ToolError) throw error
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw new ToolError('Folder nahi bana.')
  }
  await approveWrite(root, full)
  await mkdir(full, { recursive: true })
  return `Created folder ${full}`
}

export async function applyApprovedWrite(root: string, targetPath: string, content: string): Promise<void> {
  let full = targetPath
  try {
    full = await resolveInside(root, targetPath)
  } catch (error) {
    const absolute = /^[A-Za-z]:[\\/]/.test(targetPath)
    if (!absolute || isSecret(targetPath) || driveRoot(targetPath)) throw error
    full = targetPath
  }
  await mkdir(dirname(full), { recursive: true })
  await writeFile(full, content, 'utf8')
}
