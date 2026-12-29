import { existsSync } from 'fs'
import { join } from 'path'
import { readTextFile, searchFiles } from './workspaceFs'

const STOP = new Set([
  'the',
  'and',
  'for',
  'with',
  'this',
  'that',
  'from',
  'your',
  'what',
  'when',
  'kya',
  'hai',
  'mein',
  'mera',
  'mere',
  'muje',
  'mujhe',
  'aapne',
  'apne',
  'code',
  'codebase',
  'batao',
  'bata',
  'kaise',
  'kese',
  'karo',
  'karna',
  'kuch',
  'yeh',
  'yeah',
  'file',
  'files',
  'please',
  'about',
  'tell'
])

/** Folder that contains this app's source. Dev server runs with this as cwd. */
export function ownCodebaseRoot(): string {
  const candidates = [process.cwd(), join(__dirname, '../..'), join(__dirname, '../../..')]
  for (const dir of candidates) {
    if (existsSync(join(dir, 'package.json')) && existsSync(join(dir, 'server'))) return dir
  }
  return process.cwd()
}

function keywords(question: string): string[] {
  const words = question
    .split(/[^A-Za-z0-9_./\\-]+/)
    .map((word) => word.trim())
    .filter((word) => word.length >= 4 && !STOP.has(word.toLowerCase()))
  return [...new Set(words)].slice(0, 3)
}

function fileRefs(question: string): string[] {
  return [...new Set(question.match(/[\w./\\-]+\.(?:ts|tsx|js|mjs|json|md|css)/g) ?? [])].slice(0, 2)
}

/** Pull matching lines from this app's source so the model can answer without guessing. */
export async function attachOwnCodebase(question: string): Promise<string> {
  const root = ownCodebaseRoot()
  const chunks: string[] = []
  for (const ref of fileRefs(question)) {
    try {
      const text = await readTextFile(root, ref.replace(/\\/g, '/'))
      chunks.push(`File ${ref}:\n${text.slice(0, 4000)}`)
    } catch {
      /* not a file in this repo */
    }
  }
  for (const word of keywords(question)) {
    for (const area of ['server', 'client']) {
      try {
        const hit = await searchFiles(root, word, area)
        if (!hit || hit.startsWith('(no matches)') || hit.startsWith('Error')) continue
        chunks.push(`Search "${word}" in ${area}:\n${hit.slice(0, 2000)}`)
        break
      } catch {
        /* area missing */
      }
    }
  }
  if (!chunks.length) return ''
  const body = chunks.join('\n\n').slice(0, 12000)
  return `Answer from these source matches. Do not guess a file you did not read. Do not repeat the project path unless the user asked for it.\n\n${body}\n\n`
}
