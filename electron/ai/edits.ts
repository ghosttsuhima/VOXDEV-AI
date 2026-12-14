export type ProposedEdit = {
  id: string
  fileName: string
  filePath?: string
  originalContent: string
  proposedContent: string
  version?: number
}

/** Secret / credential filenames must never be attached or overwritten by AI edits. */
export function isSecretFileName(fileName: string): boolean {
  return /^\.env|\.(pem|key)$/i.test(fileName)
}

export function buildUserPrompt(
  question: string,
  file?: { name: string; content: string } | null
): string {
  if (!file) return question
  return `<file name="${file.name}">\n${file.content}\n</file>\n\n${question}`
}

export function createProposedEdit(input: {
  fileName: string
  filePath?: string
  originalContent: string
  proposedContent: string
  version?: number
}): ProposedEdit {
  return {
    id: `edit-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    fileName: input.fileName,
    filePath: input.filePath,
    originalContent: input.originalContent,
    proposedContent: input.proposedContent,
    version: input.version
  }
}

/** Simple line-oriented preview for the Agents chat approval UI. */
export function previewDiff(original: string, proposed: string, maxLines = 40): string {
  const a = original.split(/\r?\n/)
  const b = proposed.split(/\r?\n/)
  const lines: string[] = []
  const len = Math.max(a.length, b.length)
  for (let i = 0; i < len && lines.length < maxLines; i++) {
    const left = a[i]
    const right = b[i]
    if (left === right) continue
    if (left !== undefined && right === undefined) lines.push(`- ${left}`)
    else if (left === undefined && right !== undefined) lines.push(`+ ${right}`)
    else {
      lines.push(`- ${left}`)
      if (lines.length < maxLines) lines.push(`+ ${right}`)
    }
  }
  if (!lines.length) return '(no line differences detected)'
  if (lines.length >= maxLines) lines.push('…')
  return lines.join('\n')
}
