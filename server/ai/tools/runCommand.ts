import { spawn } from 'child_process'
import { stat } from 'fs/promises'
import { clearChild, isTaskAborted, throwIfAborted, trackChild } from './taskAbort'
import { resolveInside, ToolError } from './workspaceFs'
import { getPrefs } from '../../appSettings/store'
import { applyGitPrefs, approveCommand } from './policy'

const OUTPUT_LIMIT = 24_000
const COMMAND_LIMIT = 2000

const BLOCKED: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: /\bformat(\.com)?\b/i, reason: 'Yeh command allowed nahi.' },
  { pattern: /\bdiskpart\b/i, reason: 'Yeh command allowed nahi.' },
  { pattern: /\bshutdown(\.exe)?\b/i, reason: 'Yeh command allowed nahi.' },
  { pattern: /\b(restart-computer|stop-computer)\b/i, reason: 'Yeh command allowed nahi.' },
  { pattern: /\bmkfs(\.|$|\b)/i, reason: 'Yeh command allowed nahi.' },
  { pattern: /\bdd\s+if=/i, reason: 'Yeh command allowed nahi.' },
  { pattern: /\bcipher\s+\/w/i, reason: 'Yeh command allowed nahi.' },
  { pattern: /\breg(\.exe)?\s+delete\b/i, reason: 'Yeh command allowed nahi.' },
  {
    pattern: /\b(rmdir|rd|rm|del|erase|remove-item)\b[\s\S]*\b([A-Za-z]:\\?$|[A-Za-z]:\\windows\b|[A-Za-z]:\\program files)/i,
    reason: 'Yeh command allowed nahi.'
  },
  {
    pattern: /\b(curl|wget|iwr|invoke-webrequest|invoke-restmethod)\b[\s\S]*\|\s*(sh|bash|zsh|powershell|pwsh|cmd)\b/i,
    reason: 'Yeh command allowed nahi.'
  },
  { pattern: /\.env\b|credentials\.json|secrets\.json|\bid_rsa\b/i, reason: 'Secret file command allowed nahi.' }
]

function clip(text: string): string {
  if (text.length <= OUTPUT_LIMIT) return text
  return `${text.slice(0, OUTPUT_LIMIT)}\n... truncated`
}

function blockedReason(command: string): string | null {
  const trimmed = command.trim()
  if (!trimmed) return 'Command do.'
  if (trimmed.length > COMMAND_LIMIT) return 'Command bahut lambi hai.'
  for (const rule of BLOCKED) {
    if (rule.pattern.test(trimmed)) return rule.reason
  }
  return null
}

function spawnShell(command: string, cwd: string): ReturnType<typeof spawn> {
  const env = {
    ...process.env,
    CI: 'true',
    npm_config_yes: 'true',
    npm_config_fund: 'false',
    npm_config_audit: 'false'
  }
  if (process.platform === 'win32') {
    return spawn('cmd.exe', ['/d', '/s', '/c', command], {
      cwd,
      windowsHide: true,
      env,
      stdio: ['ignore', 'pipe', 'pipe']
    })
  }
  return spawn('/bin/bash', ['-lc', command], {
    cwd,
    env,
    stdio: ['ignore', 'pipe', 'pipe']
  })
}

/** Runs one shell command in the task folder and returns the captured output. */
export async function runCommand(root: string, requested: string, cwdArg?: string): Promise<string> {
  const reason = blockedReason(requested)
  if (reason) throw new ToolError(reason)
  const command = applyGitPrefs(requested.trim())
  const TIMEOUT_MS = getPrefs().commandTimeoutMin * 60 * 1000

  const cwd = await resolveInside(root, cwdArg?.trim() || '.')
  try {
    const info = await stat(cwd)
    if (!info.isDirectory()) throw new ToolError('Command ke liye folder chahiye.')
  } catch (error) {
    if (error instanceof ToolError) throw error
    throw new ToolError('Command ke liye pehle folder banao.')
  }

  throwIfAborted()
  await approveCommand(command)
  throwIfAborted()
  return await new Promise((resolve, reject) => {
    const child = spawnShell(command.trim(), cwd)
    trackChild(child)
    let stdout = ''
    let stderr = ''
    let settled = false

    const finish = (text: string): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(text)
    }

    const fail = (error: Error): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      reject(error)
    }

    const timer = setTimeout(() => {
      child.kill()
      finish(`cwd: ${cwd}\nexit: timeout\nCommand ${TIMEOUT_MS / 1000}s ke baad rok di gayi.\n${clip(`${stdout}\n${stderr}`.trim())}`)
    }, TIMEOUT_MS)

    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8')
      if (stdout.length > OUTPUT_LIMIT * 2) stdout = clip(stdout)
    })
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8')
      if (stderr.length > OUTPUT_LIMIT * 2) stderr = clip(stderr)
    })
    child.on('error', (error) => {
      clearChild(child)
      fail(error instanceof Error ? error : new Error(String(error)))
    })
    child.on('close', (code) => {
      clearChild(child)
      if (isTaskAborted()) {
        fail(new ToolError('Stopped.'))
        return
      }
      const out = clip(stdout.trim())
      const err = clip(stderr.trim())
      finish(
        [`cwd: ${cwd}`, `exit: ${code ?? 1}`, out ? `stdout:\n${out}` : '', err ? `stderr:\n${err}` : '']
          .filter(Boolean)
          .join('\n')
      )
    })
  })
}
