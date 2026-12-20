import { spawn } from 'child_process'
import { existsSync, statSync } from 'fs'
import { resolve } from 'path'
import { ToolError } from './workspaceFs'

const COMMAND_LIMIT = 4000
const OUTPUT_LIMIT = 80_000
const TIMEOUT_MS = 60_000
const SCAFFOLD_TIMEOUT_MS = 240_000

export type PlannedCommand = {
  kind: 'command'
  path: string
  command: string
  original: string
  content: string
  isDirectory: false
  timeoutMs: number
}

const SCAFFOLD_RE =
  /\b(npm|npx|yarn|pnpm|bun|vite|create-vite|create-react-app|ng|dotnet|cargo|pip|pip3|composer)\b|\b(install|create)\b/i

export function commandTimeoutMs(command: string): number {
  return SCAFFOLD_RE.test(command) ? SCAFFOLD_TIMEOUT_MS : TIMEOUT_MS
}

export function isScaffoldCommand(command: string): boolean {
  return SCAFFOLD_RE.test(command)
}

const ELEVATION_RE =
  /\b(runas|sudo|gsudo)\b|-Verb\s+RunAs\b|\bStart-Process\b[\s\S]*\bRunAs\b|\belevat(e|ion|ed)\b/i

const SECRET_RE =
  /(^|[\\/\s"'`=])\.env(\.|$|[\s"'`])|credentials\.json|secrets\.json|\.voxdev[\\/]|(^|[\\/\s"'`])id_(rsa|dsa|ed25519)\b|\.(pem|pfx|p12)\b/i

export function redactSecrets(text: string): string {
  return text
    .replace(/\b(sk|gsk|rk|xai)-[A-Za-z0-9_\-]{8,}\b/g, '[redacted]')
    .replace(/\bAIza[0-9A-Za-z_\-]{8,}\b/g, '[redacted]')
    .replace(/\b(api[_-]?key|token|password|secret|authorization)\s*[:=]\s*\S+/gi, '$1=[redacted]')
    .replace(/\bBearer\s+[A-Za-z0-9._\-]+/gi, 'Bearer [redacted]')
}

function resolveCwd(root: string, requested: string): string {
  const raw = requested.trim()
  const cwd = raw ? resolve(raw) : resolve(root)
  if (!existsSync(cwd)) throw new ToolError(`Working folder does not exist: ${cwd}`)
  try {
    if (!statSync(cwd).isDirectory()) throw new ToolError(`Working path is not a folder: ${cwd}`)
  } catch (error) {
    if (error instanceof ToolError) throw error
    throw new ToolError(error instanceof Error ? error.message : String(error))
  }
  return cwd
}

export function planCommand(root: string, command: string, cwd = ''): PlannedCommand {
  if (!root.trim() && !cwd.trim()) throw new ToolError('Open a workspace folder first.')
  const exact = command.replace(/\0/g, '').trim()
  if (!exact) throw new ToolError('A command is required.')
  if (exact.length > COMMAND_LIMIT) throw new ToolError('This command is too long.')
  if (/[\r\n]/.test(command.replace(/\0/g, ''))) {
    throw new ToolError('Send one command. Hidden extra lines are not allowed.')
  }
  if (ELEVATION_RE.test(exact)) {
    throw new ToolError('Admin elevation and UAC bypass are not allowed.')
  }
  if (SECRET_RE.test(exact)) {
    throw new ToolError('Commands that read or print secrets are not allowed.')
  }
  const folder = resolveCwd(root || cwd, cwd)
  return {
    kind: 'command',
    path: folder,
    command: exact,
    original: exact,
    content: exact,
    isDirectory: false,
    timeoutMs: commandTimeoutMs(exact)
  }
}

function clip(text: string): string {
  if (text.length <= OUTPUT_LIMIT) return text
  return `${text.slice(0, OUTPUT_LIMIT)}\n... truncated`
}

export async function runApprovedCommand(plan: PlannedCommand): Promise<string> {
  const checked = planCommand(plan.path, plan.command, plan.path)
  const timeoutMs = checked.timeoutMs || TIMEOUT_MS
  const shell = process.platform === 'win32' ? 'powershell.exe' : process.env.SHELL || '/bin/bash'
  const args =
    process.platform === 'win32'
      ? ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', checked.command]
      : ['-lc', checked.command]
  const env = isScaffoldCommand(checked.command) ? { ...process.env, CI: 'true' } : process.env

  return await new Promise((resolvePromise, reject) => {
    const child = spawn(shell, args, {
      cwd: checked.path,
      env,
      windowsHide: true
    })
    let stdout = ''
    let stderr = ''
    const timer = setTimeout(() => {
      child.kill()
      reject(new ToolError(`The command timed out after ${Math.round(timeoutMs / 1000)} seconds.`))
    }, timeoutMs)
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8')
    })
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8')
    })
    child.on('error', (error) => {
      clearTimeout(timer)
      reject(new ToolError(error.message))
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      const body = clip(redactSecrets([stdout, stderr].filter(Boolean).join('\n').trim()))
      const exit = code ?? 1
      if (!body) {
        resolvePromise(`Command finished with exit ${exit}.`)
        return
      }
      resolvePromise(`Command finished with exit ${exit}.\n${body}`)
    })
  })
}
