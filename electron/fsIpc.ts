import { BrowserWindow, dialog, ipcMain } from 'electron'
import { promises as fs } from 'fs'
import { basename, dirname, join, relative, resolve, sep } from 'path'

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
