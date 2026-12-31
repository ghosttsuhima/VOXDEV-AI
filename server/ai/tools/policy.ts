import { existsSync, readFileSync } from 'fs'
import { basename, dirname, join, relative, resolve, sep } from 'path'
import type { ToolApprovalDecision, ToolApprovalRequest, ToolCallTrace } from '../../../shared/appPrefs'
import { getPrefs } from '../../appSettings/store'
import { abortSignal } from './taskAbort'

export const IGNORE_FILE = '.voxdevignore'

/* ---------- per-task context ---------- */

type Asker = (request: ToolApprovalRequest) => void
type Done = (id: string) => void

let taskRoot = ''
let boundaryRoot = ''
let trace: ToolCallTrace[] = []
let asker: Asker | null = null
let done: Done | null = null
let counter = 0
const pending = new Map<string, (decision: ToolApprovalDecision) => void>()
/** "Always allow" choices for the rest of this session. The renderer also saves them. */
const sessionCommands = new Set<string>()
const sessionDomains = new Set<string>()

export function beginPolicyTask(root: string, onAsk: Asker, onDone: Done): void {
  cancelApprovals()
  taskRoot = root
  boundaryRoot = ''
  trace = []
  asker = onAsk
  done = onDone
  ignoreCache.clear()
}

export function setPolicyRoot(root: string, boundary = ''): void {
  taskRoot = root
  boundaryRoot = boundary
}

export function policyRoot(): string {
  return taskRoot
}

export function takeTrace(): ToolCallTrace[] {
  const out = trace
  trace = []
  return out
}

export function recordTool(name: string, args: Record<string, unknown>, output: string): void {
  if (trace.length >= 60) return
  const target = [args.command, args.path, args.query, args.url].find(
    (value): value is string => typeof value === 'string' && value.trim().length > 0
  )
  trace.push({
    name,
    target: (target ?? '').slice(0, 200),
    output: output.slice(0, 2000),
    ok: !output.startsWith('Error:') && !/\nexit: (?!0\b)/.test(output)
  })
}

export function answerApproval(id: string, decision: ToolApprovalDecision): boolean {
  const settle = pending.get(id)
  if (!settle) return false
  settle(decision === 'allow' || decision === 'always' ? decision : 'deny')
  return true
}

export function forgetSessionApprovals(): void {
  sessionCommands.clear()
  sessionDomains.clear()
}

export function cancelApprovals(): void {
  for (const settle of [...pending.values()]) settle('deny')
}

export function requestApproval(
  request: Omit<ToolApprovalRequest, 'id'>
): Promise<ToolApprovalDecision> {
  const send = asker
  const finish = done
  const signal = abortSignal()
  if (!send || signal?.aborted) return Promise.resolve('deny')
  counter += 1
  const id = `tool-${Date.now()}-${counter}`
  return new Promise((resolveDecision) => {
    const onAbort = (): void => settle('deny')
    const settle = (decision: ToolApprovalDecision): void => {
      if (!pending.delete(id)) return
      signal?.removeEventListener('abort', onAbort)
      finish?.(id)
      resolveDecision(decision)
    }
    pending.set(id, settle)
    signal?.addEventListener('abort', onAbort, { once: true })
    send({ ...request, id })
  })
}

/* ---------- paths ---------- */

function norm(value: string): string {
  const full = resolve(value)
  return process.platform === 'win32' ? full.toLowerCase() : full
}

export function isInside(root: string, full: string): boolean {
  if (!root) return false
  const base = norm(root)
  const target = norm(full)
  return target === base || target.startsWith(base.endsWith(sep) ? base : base + sep)
}

function globToRegExp(pattern: string): RegExp {
  let out = ''
  const text = pattern.replace(/\\/g, '/')
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === '*') {
      if (text[i + 1] === '*') {
        if (text[i + 2] === '/') {
          out += '(?:.*/)?'
          i += 2
        } else {
          out += '.*'
          i += 1
        }
      } else out += '[^/]*'
    } else if (ch === '?') out += '[^/]'
    else out += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&')
  }
  return new RegExp(`^${out}$`, process.platform === 'win32' ? 'i' : '')
}

/** gitignore-style match of a relative path. A matching parent folder covers its children. */
export function matchesGlob(relPath: string, rawPattern: string): boolean {
  let pattern = rawPattern.trim().replace(/\\/g, '/')
  if (!pattern || pattern.startsWith('#') || pattern.startsWith('!')) return false
  pattern = pattern.replace(/\/+$/, '').replace(/^\.\//, '')
  const anchored = pattern.includes('/')
  pattern = pattern.replace(/^\/+/, '')
  if (!pattern) return false
  const re = globToRegExp(pattern)
  const parts = relPath.replace(/\\/g, '/').split('/').filter(Boolean)
  for (let i = 0; i < parts.length; i++) {
    if (re.test(anchored ? parts.slice(0, i + 1).join('/') : parts[i])) return true
  }
  return false
}

const ignoreCache = new Map<string, string[]>()

export function clearIgnoreCache(): void {
  ignoreCache.clear()
}

function ignoreFilePatterns(dir: string): string[] {
  const key = norm(dir)
  const hit = ignoreCache.get(key)
  if (hit) return hit
  let patterns: string[] = []
  const file = join(dir, IGNORE_FILE)
  if (existsSync(file)) {
    try {
      patterns = readFileSync(file, 'utf8')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith('#'))
    } catch {
      patterns = []
    }
  }
  ignoreCache.set(key, patterns)
  return patterns
}

export function isIgnored(root: string, full: string): boolean {
  const prefs = getPrefs()
  const base = root && isInside(root, full) ? root : ''
  const rel = base ? relative(base, full) : basename(full)
  if (base && !rel) return false
  if (prefs.ignorePatterns.some((pattern) => matchesGlob(rel, pattern))) return true
  if (!base || !prefs.respectIgnoreFile) return false
  if (ignoreFilePatterns(base).some((pattern) => matchesGlob(rel, pattern))) return true
  if (!prefs.hierarchicalIgnore) return false
  let dir = dirname(full)
  while (isInside(base, dir) && norm(dir) !== norm(base)) {
    const inner = relative(dir, full)
    if (ignoreFilePatterns(dir).some((pattern) => matchesGlob(inner, pattern))) return true
    dir = dirname(dir)
  }
  return false
}

function readAllowed(full: string): boolean {
  return getPrefs().readAllowlist.some((entry) => {
    if (!/[*?]/.test(entry)) return isInside(entry, full)
    return globToRegExp(entry).test(full.replace(/\\/g, '/'))
  })
}

/** Returns a reason when settings forbid reading this path. */
export function readBlockReason(full: string, root = taskRoot): string | null {
  if (isIgnored(root, full)) return `${basename(full)} is excluded by Ignore Files in Settings.`
  const boundary = boundaryRoot || root
  if (getPrefs().readAccess === 'workspace' && boundary && !isInside(boundary, full) && !readAllowed(full)) {
    return 'Read Access is limited to the workspace. Add this path to the Read Allowlist in Settings.'
  }
  return null
}

export async function approveWrite(root: string, full: string): Promise<void> {
  if (isIgnored(root, full)) throw new Error(`${basename(full)} is excluded by Ignore Files in Settings.`)
  if (!getPrefs().externalFileProtection || isInside(boundaryRoot || root, full)) return
  const decision = await requestApproval({
    kind: 'write',
    title: 'Change a file outside the workspace?',
    detail: full,
    canAlwaysAllow: false
  })
  if (decision === 'deny') throw new Error('User denied a change outside the workspace.')
}

export async function approveDelete(root: string, full: string): Promise<void> {
  if (getPrefs().fileDeletionProtection) {
    const decision = await requestApproval({
      kind: 'delete',
      title: 'Allow Agent to delete this?',
      detail: full,
      canAlwaysAllow: false
    })
    if (decision === 'deny') throw new Error('User denied this deletion.')
    return
  }
  await approveWrite(root, full)
}

/* ---------- commands ---------- */

const CHAINED = /[&|;<>`\r\n^%]|\$\(/

function commandMatches(command: string, entry: string): boolean {
  const cmd = command.trim().toLowerCase().replace(/\s+/g, ' ')
  const want = entry.trim().toLowerCase().replace(/\s+/g, ' ')
  if (!want) return false
  if (want.endsWith('*')) return cmd.startsWith(want.slice(0, -1))
  return cmd === want || cmd.startsWith(`${want} `)
}

function commandSegments(command: string): string[] {
  return command
    .split(/&&|\|\||[|;&\r\n]/)
    .map((part) => part.trim().replace(/^[@(]+/, ''))
    .filter(Boolean)
}

/** The program (plus subcommand for git/npm) remembered by "Always allow". */
export function commandKey(command: string): string {
  const [program = '', sub = ''] = command.trim().split(/\s+/)
  const multi = /^(git|npm|npx|pnpm|yarn|pip|docker|cargo|dotnet)$/i.test(program)
  return multi && sub && !sub.startsWith('-') ? `${program} ${sub}` : program
}

export async function approveCommand(command: string): Promise<void> {
  const prefs = getPrefs()
  const segments = commandSegments(command)
  for (const entry of prefs.commandDenylist) {
    if (segments.some((part) => commandMatches(part, entry)) || commandMatches(command, entry)) {
      throw new Error(`"${entry}" is on the Command Denylist in Settings.`)
    }
  }
  if (
    prefs.blockForcePush &&
    segments.some((part) => /^git\b.*\bpush\b.*(\s--force|\s-f\b|\s\+\S)/i.test(part))
  ) {
    throw new Error('Force push is blocked in Source Control settings.')
  }
  if (prefs.runMode !== 'allowlist') return
  const allowed =
    !CHAINED.test(command) &&
    [...prefs.commandAllowlist, ...sessionCommands].some((entry) => commandMatches(command, entry))
  if (allowed) return
  const decision = await requestApproval({
    kind: 'command',
    title: 'Run this command?',
    detail: command,
    canAlwaysAllow: !CHAINED.test(command),
    remember: commandKey(command)
  })
  if (decision === 'deny') throw new Error('User denied this command. Do not retry it.')
  if (decision === 'always' && !CHAINED.test(command)) sessionCommands.add(commandKey(command))
}

export function applyGitPrefs(command: string): string {
  const prefs = getPrefs()
  let next = command
  if (prefs.branchPrefix) {
    next = next.replace(
      /(\bgit\s+(?:checkout\s+-b|switch\s+-c|switch\s+--create|branch)\s+)([A-Za-z0-9._][\w./-]*)/gi,
      (whole, head: string, name: string) =>
        name.startsWith(prefs.branchPrefix) ? whole : `${head}${prefs.branchPrefix}${name}`
    )
  }
  if (prefs.commitAttribution && /\bgit\s+commit\b/i.test(next) && !CHAINED.test(next)) {
    next = `${next} --trailer "Made-with: VOXDEV"`
  }
  return next
}

export function domainAllowed(host: string): boolean {
  const list = [...getPrefs().fetchAllowlist, ...sessionDomains]
  const target = host.toLowerCase()
  return list.some((raw) => {
    const entry = raw.toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '')
    if (entry.startsWith('*.')) return target.endsWith(entry.slice(1))
    return target === entry
  })
}

export async function approveFetch(url: URL): Promise<void> {
  if (!getPrefs().fetchAllowlist.length || domainAllowed(url.hostname)) return
  const decision = await requestApproval({
    kind: 'fetch',
    title: 'Fetch this page?',
    detail: url.toString(),
    canAlwaysAllow: true,
    remember: url.hostname
  })
  if (decision === 'deny') throw new Error('User denied fetching this URL.')
  if (decision === 'always') sessionDomains.add(url.hostname)
}

/** Light cleanup for files the agent writes. */
export function formatAgentEdit(path: string, content: string): string {
  if (!getPrefs().autoFormatEdits || !content) return content
  if (/\.json$/i.test(path)) {
    try {
      return `${JSON.stringify(JSON.parse(content), null, 2)}\n`
    } catch {
      /* leave invalid JSON alone */
    }
  }
  const eol = content.includes('\r\n') ? '\r\n' : '\n'
  const keepTrailing = /\.(md|mdx)$/i.test(path)
  const lines = content.split(/\r?\n/).map((line) => (keepTrailing ? line : line.replace(/[ \t]+$/, '')))
  return `${lines.join(eol).replace(/(\r?\n)+$/, '')}${eol}`
}
