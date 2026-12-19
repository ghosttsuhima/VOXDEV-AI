import { previewDiff } from '../edits'
import { applyPlannedAction, type PlannedFileAction } from './workspaceFs'

export type FileAction = {
  id: string
  kind: PlannedFileAction['kind']
  path: string
  originalContent: string
  proposedContent: string
  isDirectory: boolean
  diffPreview: string
}

type StoredAction = PlannedFileAction & {
  id: string
  windowId: number
  root: string
}

const pending = new Map<string, StoredAction>()

export function stashFileAction(windowId: number, root: string, plan: PlannedFileAction): FileAction {
  const id = `fs-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  pending.set(id, { ...plan, id, windowId, root })
  const originalContent = plan.kind === 'write' ? plan.original : plan.original
  const proposedContent =
    plan.kind === 'write' ? plan.content : plan.kind === 'delete' ? '(deleted)' : '(folder)'
  return {
    id,
    kind: plan.kind,
    path: plan.path,
    originalContent,
    proposedContent,
    isDirectory: plan.isDirectory,
    diffPreview:
      plan.kind === 'write'
        ? previewDiff(plan.original, plan.content)
        : plan.kind === 'delete'
          ? `Delete ${plan.isDirectory ? 'folder' : 'file'}: ${plan.path}`
          : `Create folder: ${plan.path}`
  }
}

export async function applyPendingFileAction(
  windowId: number,
  id: string,
  approve: boolean
): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  const stored = pending.get(id)
  if (!stored || stored.windowId !== windowId) {
    return { ok: false, error: 'That file action is no longer waiting.' }
  }
  pending.delete(id)
  if (!approve) return { ok: true, text: 'File action cancelled.' }
  try {
    const text = await applyPlannedAction(stored.root, stored)
    return { ok: true, text }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}
