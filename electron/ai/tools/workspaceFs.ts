import { realpath, readdir, readFile, stat, mkdir, writeFile, rm } from 'fs/promises'
import { homedir } from 'os'
import { basename, dirname, join, relative, resolve, sep } from 'path'

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'out'])
const READ_LIMIT = 100_000
const LIST_LIMIT = 200

export class ToolError extends Error {}

export type FileActionKind = 'write' | 'delete' | 'mkdir'

export type PlannedFileAction = {
  kind: FileActionKind
  path: string
  original: string
  content: string
  isDirectory: boolean
  relocatedFrom?: string
}

function normalize(value: string): string {
  return process.platform === 'win32' ? value.toLowerCase() : value
}

function insideRoot(root: string, full: string): boolean {
  const base = normalize(root)
  const target = normalize(full)
  return target === base || target.startsWith(base.endsWith(sep) ? base : base + sep)
}

function samePath(left: string, right: string): boolean {
  return normalize(left.replace(/[\\/]+$/, '')) === normalize(right.replace(/[\\/]+$/, ''))
}

function isSecret(filePath: string): boolean {
  const name = basename(filePath)
  if (/^\.env(\.|$)|credentials\.json$|secrets\.json$|(^|\/|\\)id_(rsa|dsa|ed25519)$/i.test(name)) {
    return true
  }
  if (/\.(pem|key|pfx|p12)$/i.test(name)) return true
  return filePath.split(/[\\/]/).some((part) => part.toLowerCase() === '.voxdev')
}

function driveRoot(filePath: string): boolean {
  return /^[A-Za-z]:\\?$/.test(filePath.replace(/[\\/]+$/, '')) || filePath === '/'
}

function otherUserPath(full: string): boolean {
  const home = homedir()
  if (process.platform === 'win32') {
    const usersRoot = dirname(home)
    if (!insideRoot(usersRoot, full)) return false
    if (insideRoot(home, full)) return false
    const publicHome = join(usersRoot, 'Public')
    if (insideRoot(publicHome, full)) return false
    return true
  }
  const homeRoot = dirname(home)
  if (!insideRoot(homeRoot, full)) return false
  return !insideRoot(home, full)
}

function osDenied(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException)?.code
  return code === 'EACCES' || code === 'EPERM' || code === 'EBUSY' || code === 'ENOTEMPTY'
}

function publicDesktopRoot(): string {
  return join(dirname(homedir()), 'Public', 'Desktop')
}

function underPublicDesktop(full: string): boolean {
  if (process.platform !== 'win32') return false
  return insideRoot(publicDesktopRoot(), full)
}

async function canCreateIn(dir: string): Promise<boolean> {
  const probe = join(dir, `.voxdev-write-probe-${process.pid}-${Date.now()}`)
  try {
    await mkdir(probe)
    return true
  } catch {
    return false
  } finally {
    try {
      await rm(probe, { recursive: true, force: true })
    } catch {
      /* probe folder is gone or was never created */
    }
  }
}

async function userWritableDesktop(): Promise<string> {
  const home = homedir()
  const candidates = [join(home, 'Desktop'), join(home, 'OneDrive', 'Desktop')]
  for (const dir of candidates) {
    try {
      const info = await stat(dir)
      if (info.isDirectory() && (await canCreateIn(dir))) return dir
    } catch {
      /* try the next Desktop folder */
    }
  }
  throw new ToolError('Your Desktop folder is not writable.')
}

/** Public Desktop is often read-only for a normal user. Keep the name, use a folder they can write. */
export async function placeWritableMkdir(
  full: string
): Promise<{ path: string; relocatedFrom?: string }> {
  if (!underPublicDesktop(full)) return { path: full }
  let current = full
  while (underPublicDesktop(current) || samePath(current, publicDesktopRoot())) {
    try {
      const info = await stat(current)
      if (info.isDirectory() && (await canCreateIn(current))) return { path: full }
      break
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') break
      const parent = dirname(current)
      if (parent === current) break
      current = parent
    }
  }
  const desktop = await userWritableDesktop()
  const rel = relative(publicDesktopRoot(), full)
  const placed = !rel || rel.startsWith('..') ? join(desktop, basename(full)) : join(desktop, rel)
  return { path: placed, relocatedFrom: full }
}

export function describeFsError(error: unknown): string {
  if (error instanceof ToolError) return error.message
  const err = error as NodeJS.ErrnoException
  if (err && typeof err === 'object' && err.code) {
    if (osDenied(error) || err.code === 'EACCES' || err.code === 'EPERM') {
      return `Windows denied access (${err.code}): ${err.message}`
    }
    return `${err.code}: ${err.message}`
  }
  return error instanceof Error ? error.message : String(error)
}

function assertAllowed(rootReal: string, full: string): void {
  if (isSecret(full) || driveRoot(full)) {
    throw new ToolError('This path is not allowed.')
  }
  if (otherUserPath(full)) {
    throw new ToolError('Other users\' files are not allowed.')
  }
  if (!insideRoot(rootReal, full)) return
  const rel = full.slice(rootReal.length)
  if (rel.split(/[\\/]/).some((part) => SKIP_DIRS.has(part))) {
    throw new ToolError('This folder is closed to file tools.')
  }
}

/** Relative paths stay in the open workspace. Absolute paths the user named are allowed on this machine. */
export async function resolveAllowed(root: string, requestedPath: string): Promise<string> {
  if (!root.trim()) throw new ToolError('Open a workspace folder first.')
  const rootReal = await realpath(root)
  const requested = (requestedPath || '.').replace(/\0/g, '').trim() || '.'
  const target = resolve(rootReal, requested)
  try {
    const full = await realpath(target)
    assertAllowed(rootReal, full)
    return full
  } catch (error) {
    if (error instanceof ToolError) throw error
    if (osDenied(error)) throw new ToolError(describeFsError(error))
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw new ToolError(describeFsError(error))
    }
  }

  const missing: string[] = []
  let current = target
  while (current !== dirname(current)) {
    try {
      const existing = await realpath(current)
      const info = await stat(existing)
      if (!info.isDirectory()) throw new ToolError('Path could not be resolved.')
      const full = join(existing, ...missing)
      assertAllowed(rootReal, full)
      return full
    } catch (error) {
      if (error instanceof ToolError) throw error
      if (osDenied(error)) throw new ToolError(describeFsError(error))
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw new ToolError(describeFsError(error))
      }
      missing.unshift(basename(current))
      current = dirname(current)
    }
  }
  throw new ToolError('Path could not be resolved.')
}

export async function listFiles(root: string, requestedPath = '.'): Promise<string> {
  const full = await resolveAllowed(root, requestedPath || '.')
  try {
    const info = await stat(full)
    if (!info.isDirectory()) throw new ToolError('This path is not a folder.')
    const entries = await readdir(full, { withFileTypes: true })
    const lines: string[] = []
    for (const entry of entries) {
      if (isSecret(join(full, entry.name))) continue
      if (lines.length >= LIST_LIMIT) {
        lines.push(`... ${entries.length - LIST_LIMIT} more`)
        break
      }
      lines.push(`${entry.isDirectory() ? 'dir' : 'file'} ${entry.name}`)
    }
    return lines.join('\n') || '(empty)'
  } catch (error) {
    if (error instanceof ToolError) throw error
    throw new ToolError(describeFsError(error))
  }
}

export async function readTextFile(root: string, requestedPath: string): Promise<string> {
  if (!requestedPath.trim()) throw new ToolError('A path is required.')
  const full = await resolveAllowed(root, requestedPath)
  try {
    const info = await stat(full)
    if (!info.isFile()) throw new ToolError('This path is not a file.')
    const raw = await readFile(full)
    if (raw.includes(0)) throw new ToolError('Binary files are skipped.')
    const text = raw.toString('utf8')
    if (text.length <= READ_LIMIT) return text
    return `${text.slice(0, READ_LIMIT)}\n... truncated`
  } catch (error) {
    if (error instanceof ToolError) throw error
    throw new ToolError(describeFsError(error))
  }
}

export async function planWrite(
  root: string,
  requestedPath: string,
  content: string
): Promise<PlannedFileAction> {
  if (!requestedPath.trim()) throw new ToolError('A path is required.')
  const full = await resolveAllowed(root, requestedPath)
  let original = ''
  try {
    const info = await stat(full)
    if (info.isDirectory()) throw new ToolError('Cannot write a folder as a file.')
    if (info.size > 1_000_000) throw new ToolError('This file is too large to rewrite.')
    original = (await readFile(full)).toString('utf8')
  } catch (error) {
    if (error instanceof ToolError) throw error
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw new ToolError(describeFsError(error))
    }
  }
  return { kind: 'write', path: full, original, content, isDirectory: false }
}

export async function planMkdir(root: string, requestedPath: string): Promise<PlannedFileAction> {
  if (!requestedPath.trim() || requestedPath.trim() === '.') {
    throw new ToolError('Give a folder name.')
  }
  const requested = await resolveAllowed(root, requestedPath)
  const placed = await placeWritableMkdir(requested)
  const full = placed.path
  try {
    const info = await stat(full)
    if (info.isDirectory()) {
      return {
        kind: 'mkdir',
        path: full,
        original: '',
        content: '',
        isDirectory: true,
        relocatedFrom: placed.relocatedFrom
      }
    }
    throw new ToolError('A file already exists at this path.')
  } catch (error) {
    if (error instanceof ToolError) throw error
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw new ToolError(describeFsError(error))
    }
  }
  return {
    kind: 'mkdir',
    path: full,
    original: '',
    content: '',
    isDirectory: true,
    relocatedFrom: placed.relocatedFrom
  }
}

function protectedDelete(full: string, extra: string[]): boolean {
  const trimmed = full.replace(/[\\/]+$/, '')
  if (driveRoot(trimmed)) return true
  if (/^[A-Za-z]:\\(windows|program files( \(x86\))?|programdata)$/i.test(trimmed)) return true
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

export async function planDelete(root: string, requestedPath: string): Promise<PlannedFileAction> {
  const requested = requestedPath.trim() || '.'
  const full = requested === '.' ? await realpath(root) : await resolveAllowed(root, requested)
  const rootReal = await realpath(root)
  if (protectedDelete(full, [rootReal]) || isSecret(full) || otherUserPath(full)) {
    throw new ToolError('This path cannot be deleted.')
  }
  try {
    const info = await stat(full)
    return {
      kind: 'delete',
      path: full,
      original: info.isDirectory() ? '(folder)' : '',
      content: '',
      isDirectory: info.isDirectory()
    }
  } catch (error) {
    if (error instanceof ToolError) throw error
    throw new ToolError(describeFsError(error))
  }
}

export async function applyPlannedAction(root: string, action: PlannedFileAction): Promise<string> {
  const full = await resolveAllowed(root, action.path)
  try {
    if (action.kind === 'write') {
      await mkdir(dirname(full), { recursive: true })
      await writeFile(full, action.content, 'utf8')
      return `Wrote ${full}`
    }
    if (action.kind === 'mkdir') {
      const placed = await placeWritableMkdir(full)
      await mkdir(placed.path, { recursive: true })
      if (placed.relocatedFrom || action.relocatedFrom) {
        return `Public Desktop is not writable for this user. Created folder ${placed.path}`
      }
      return `Created folder ${placed.path}`
    }
    const rootReal = await realpath(root)
    if (protectedDelete(full, [rootReal]) || isSecret(full)) {
      throw new ToolError('This path cannot be deleted.')
    }
    await rm(full, { recursive: true, force: false })
    return `Deleted ${full}`
  } catch (error) {
    if (error instanceof ToolError) throw error
    throw new ToolError(describeFsError(error))
  }
}
