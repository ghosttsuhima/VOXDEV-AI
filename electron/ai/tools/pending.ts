import { previewDiff } from '../edits'
import { runApprovedCommand, type PlannedCommand } from './command'
import { applyPlannedAction, type PlannedFileAction } from './workspaceFs'

export type FileActionKind = PlannedFileAction['kind'] | 'command'

export type FileAction = {
  id: string
  kind: FileActionKind
  path: string
  originalContent: string
  proposedContent: string
  isDirectory: boolean
  diffPreview: string
}

type StoredFile = PlannedFileAction & {
  id: string
  windowId: number
  root: string
}

type StoredCommand = PlannedCommand & {
  id: string
  windowId: number
  root: string
}

type StoredAction = StoredFile | StoredCommand

const pending = new Map<string, StoredAction>()

function nextId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

export function stashFileAction(windowId: number, root: string, plan: PlannedFileAction): FileAction {
  const id = nextId('fs')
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
          : plan.relocatedFrom
            ? `Create folder: ${plan.path}\nPublic Desktop is not writable, so this uses your Desktop.`
            : `Create folder: ${plan.path}`
  }
}

export function stashCommandAction(windowId: number, root: string, plan: PlannedCommand): FileAction {
  const id = nextId('cmd')
  pending.set(id, { ...plan, id, windowId, root })
  return {
    id,
    kind: 'command',
    path: plan.path,
    originalContent: plan.command,
    proposedContent: plan.command,
    isDirectory: false,
    diffPreview: plan.command
  }
}

export async function applyPendingFileAction(
  windowId: number,
  id: string,
  approve: boolean
): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  const stored = pending.get(id)
  if (!stored || stored.windowId !== windowId) {
    return { ok: false, error: 'That action is no longer waiting.' }
  }
  pending.delete(id)
  if (!approve) {
    return {
      ok: true,
      text: stored.kind === 'command' ? 'Terminal command cancelled.' : 'File action cancelled.'
    }
  }
  try {
    if (stored.kind === 'command') {
      const text = await runApprovedCommand(stored)
      return { ok: true, text }
    }
    const text = await applyPlannedAction(stored.root, stored)
    return { ok: true, text }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}
