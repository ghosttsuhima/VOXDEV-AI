import { readdirSync, statSync } from 'fs'
import { basename, dirname, join } from 'path'
import { ownCodebaseRoot } from './codebase'
import { recallCreate } from './lastCreate'
import { deleteAllowed } from './workspaceFs'

function wantsDelete(question: string): boolean {
  const prose = question.replace(/[A-Za-z]:\\[^\r\n"']+/g, ' ').replace(/[A-Za-z]:\/[^\r\n"']+/g, ' ')
  return /\b(delete|hatao|hata|mitao|remove|uda)\b/i.test(prose)
}

function childTarget(question: string, folderName: string): string {
  const file = question.match(/\b([A-Za-z0-9_-]+\.[A-Za-z0-9]{1,8})\b/i)?.[1]
  if (file && file.toLowerCase() !== folderName.toLowerCase()) return file
  const named = question.match(/\b(?:delete|hatao|remove|mitao)\s+["']?([A-Za-z0-9_-]+)["']?/i)?.[1]
  const skip = /^(folder|file|karo|krdo|this|that|na|nahi|nhi|naam|name|please)$/i
  if (named && named.toLowerCase() !== folderName.toLowerCase() && !skip.test(named)) return named
  return '.'
}

function newestRecentChild(dir: string): string | null {
  const cutoff = Date.now() - 6 * 60 * 60 * 1000
  let best: { path: string; mtime: number } | null = null
  let recent = 0
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return null
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const full = join(dir, entry.name)
    let mtime = 0
    try {
      mtime = statSync(full).mtimeMs
    } catch {
      continue
    }
    if (mtime < cutoff) continue
    recent += 1
    if (!best || mtime > best.mtime) best = { path: full, mtime }
  }
  return recent === 1 && best ? best.path : null
}

function inside(parent: string, child: string): boolean {
  const root = parent.toLowerCase()
  const path = child.toLowerCase()
  return path.startsWith(root.endsWith('\\') ? root : `${root}\\`)
}

async function removePath(root: string, relative: string): Promise<string> {
  const text = await deleteAllowed(root, relative, [ownCodebaseRoot()])
  return `${text}. Tell the user this path was deleted.`
}

/** Deletes the named child, or the last folder this app created. Never deletes Desktop itself. */
export async function tryDeleteFromRequest(question: string, taskDir?: string): Promise<string> {
  if (!wantsDelete(question)) return ''
  const last = recallCreate()
  if (taskDir) {
    const child = childTarget(question, basename(taskDir))
    if (child !== '.') {
      try {
        return await removePath(taskDir, child)
      } catch (error) {
        return error instanceof Error ? error.message : String(error)
      }
    }
    try {
      return await removePath(taskDir, '.')
    } catch (error) {
      const reason = error instanceof Error ? error.message : ''
      if (reason.startsWith('User denied')) return reason
      if (last && inside(taskDir, last)) {
        try {
          return await removePath(dirname(last), basename(last))
        } catch (error) {
          return error instanceof Error ? error.message : String(error)
        }
      }
      const recent = newestRecentChild(taskDir)
      if (recent) {
        try {
          return await removePath(dirname(recent), basename(recent))
        } catch (error) {
          return error instanceof Error ? error.message : String(error)
        }
      }
      return `Yeh folder khud delete nahi hota: ${taskDir}. Andar wale folder ka naam bolo.`
    }
  }
  if (!last) return ''
  try {
    return await removePath(dirname(last), basename(last))
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}
