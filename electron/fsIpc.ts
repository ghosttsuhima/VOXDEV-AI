import { BrowserWindow, dialog, ipcMain } from 'electron'
import { promises as fs } from 'fs'
import { basename, dirname, join, relative, resolve, sep } from 'path'
import { registerProjectSecretsRoot } from './ai-settings/store'

export interface DirEntry {
  name: string
  path: string
  isDirectory: boolean
}

function isPathInside(root: string, target: string): boolean {
  const resolvedRoot = resolve(root)
  const resolvedTarget = resolve(target)
  const rel = relative(resolvedRoot, resolvedTarget)
  return rel === '' || (!rel.startsWith('..') && !rel.startsWith(`..${sep}`))
}

async function assertReadableFile(filePath: string): Promise<void> {
  const stat = await fs.stat(filePath)
  if (!stat.isFile()) {
    throw new Error('Not a file')
  }
  if (stat.size > 5 * 1024 * 1024) {
    throw new Error('File is larger than 5 MB')
  }
}

export function registerFsIpc(): void {
  ipcMain.handle('fs:list-dir', async (_event, dirPath: string): Promise<DirEntry[]> => {
    const entries = await fs.readdir(dirPath, { withFileTypes: true })
    return entries
      .filter((entry) => entry.name !== '.git' && entry.name !== 'node_modules')
      .map((entry) => ({
        name: entry.name,
        path: join(dirPath, entry.name),
        isDirectory: entry.isDirectory()
      }))
      .sort((a, b) => {
        if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1
        return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
      })
  })

  ipcMain.handle('fs:read-file', async (_event, filePath: string): Promise<string> => {
    await assertReadableFile(filePath)
    return fs.readFile(filePath, 'utf8')
  })

  ipcMain.handle(
    'fs:write-file',
    async (_event, payload: { path: string; content: string }): Promise<{ success: boolean }> => {
      await fs.mkdir(dirname(payload.path), { recursive: true })
      await fs.writeFile(payload.path, payload.content, 'utf8')
      return { success: true }
    }
  )

  ipcMain.handle('fs:path-exists', async (_event, targetPath: string): Promise<boolean> => {
    try {
      await fs.access(targetPath)
      return true
    } catch {
      return false
    }
  })

  ipcMain.handle(
    'fs:mkdir',
    async (_event, payload: { path: string }): Promise<{ success: boolean }> => {
      await fs.mkdir(payload.path, { recursive: true })
      return { success: true }
    }
  )

  ipcMain.handle(
    'fs:create-file',
    async (
      _event,
      payload: { path: string; content?: string }
    ): Promise<{ success: boolean; created: boolean }> => {
      try {
        await fs.access(payload.path)
        return { success: false, created: false }
      } catch {
        /* missing — create */
      }
      await fs.mkdir(dirname(payload.path), { recursive: true })
      await fs.writeFile(payload.path, payload.content ?? '', { encoding: 'utf8', flag: 'wx' })
      return { success: true, created: true }
    }
  )

  /**
   * Ensure a workspace folder exists for the IDE.
   * Creates the requested path when missing (under C:\Projects / home Projects),
   * otherwise falls back to an existing sibling (VOXDEV-AI) or creates a default.
   */
  ipcMain.handle(
    'fs:ensure-workspace',
    async (
      _event,
      payload: { folderName?: string; folderPath?: string }
    ): Promise<{ folderName: string; folderPath: string; created: boolean; fallback: boolean }> => {
      const finish = (result: {
        folderName: string
        folderPath: string
        created: boolean
        fallback: boolean
      }) => {
        try {
          registerProjectSecretsRoot(result.folderPath)
        } catch {
          /* ignore */
        }
        return result
      }

      const projectsRoot = resolve(process.env.USERPROFILE || 'C:\\', 'Projects')
      // Prefer C:\Projects on this machine layout when present.
      const preferredRoot = resolve('C:\\Projects')
      const root = await fs
        .access(preferredRoot)
        .then(() => preferredRoot)
        .catch(async () => {
          await fs.mkdir(projectsRoot, { recursive: true })
          return projectsRoot
        })

      const requestedName = (payload.folderName || basename(payload.folderPath || '') || 'workspace').trim()
      const requestedPath = payload.folderPath
        ? resolve(payload.folderPath)
        : join(root, requestedName)

      const ensureDir = async (dir: string, name: string, created: boolean, fallback: boolean) => {
        await fs.mkdir(dir, { recursive: true })
        const readme = join(dir, 'README.md')
        try {
          await fs.access(readme)
        } catch {
          await fs.writeFile(
            readme,
            `# ${name}\n\nVOXDEV workspace folder.\n`,
            'utf8'
          )
        }
        return finish({ folderName: name, folderPath: dir, created, fallback })
      }

      try {
        const stat = await fs.stat(requestedPath)
        if (stat.isDirectory()) {
          return finish({
            folderName: requestedName || basename(requestedPath),
            folderPath: requestedPath,
            created: false,
            fallback: false
          })
        }
      } catch {
        // missing — create below
      }

      // Create the requested folder when its parent exists (or is creatable under Projects).
      try {
        if (isPathInside(root, requestedPath) || isPathInside(preferredRoot, requestedPath)) {
          return await ensureDir(requestedPath, requestedName || basename(requestedPath), true, false)
        }
      } catch {
        /* fall through */
      }

      // Fallback to existing VOXDEV-AI / first real project under root.
      const fallbackCandidates = [
        join(root, 'VOXDEV-AI'),
        join(preferredRoot, 'VOXDEV-AI'),
        resolve(process.cwd())
      ]
      for (const candidate of fallbackCandidates) {
        try {
          const stat = await fs.stat(candidate)
          if (stat.isDirectory()) {
            return finish({
              folderName: basename(candidate),
              folderPath: candidate,
              created: false,
              fallback: true
            })
          }
        } catch {
          /* try next */
        }
      }

      const createdPath = join(root, requestedName || 'voxdev-workspace')
      return await ensureDir(createdPath, requestedName || 'voxdev-workspace', true, false)
    }
  )

  ipcMain.handle(
    'fs:save-as',
    async (
      event,
      payload: { defaultPath?: string; content: string; workspaceRoot?: string }
    ): Promise<{ path: string; name: string } | null> => {
      const win = BrowserWindow.fromWebContents(event.sender)
      const result = win
        ? await dialog.showSaveDialog(win, {
            defaultPath: payload.defaultPath,
            filters: [{ name: 'All Files', extensions: ['*'] }]
          })
        : await dialog.showSaveDialog({
            defaultPath: payload.defaultPath,
            filters: [{ name: 'All Files', extensions: ['*'] }]
          })
      if (result.canceled || !result.filePath) return null
      if (payload.workspaceRoot && !isPathInside(payload.workspaceRoot, result.filePath)) {
        // Still allow saving outside the workspace when the user picks a path.
      }
      await fs.mkdir(dirname(result.filePath), { recursive: true })
      await fs.writeFile(result.filePath, payload.content, 'utf8')
      return { path: result.filePath, name: basename(result.filePath) }
    }
  )
}
