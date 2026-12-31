import { existsSync, mkdirSync, statSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import { isSecretFileName } from '../edits'
import { rememberCreate } from './lastCreate'
import { placeFolder } from './places'
import { isCodingTask } from './plainTalk'

const FOLDER_CREATE_CAP = 100

const SKIP_NAME = new Set([
  'folder',
  'file',
  'create',
  'banao',
  'bana',
  'bnana',
  'bnao',
  'andar',
  'mein',
  'mere',
  'laptop',
  'ek',
  'iss',
  'this',
  'ke',
  'ka',
  'ki',
  'ko',
  'me',
  'krdo',
  'karo',
  'new',
  'naya',
  'nayi',
  'inside',
  'named',
  'naam',
  'name',
  'delete',
  'hatao',
  'hata',
  'remove',
  'mitao',
  'na',
  'nahi',
  'nhi',
  'folders',
  'desktop',
  'documents',
  'docs',
  'downloads',
  'pictures',
  'music',
  'videos',
  'onedrive',
  'par',
  'pe'
])

function peelExisting(raw: string): string | null {
  let path = raw.trim().replace(/^["'`<]+/, '').replace(/["'`>,.;!?)]+$/g, '')
  while (path.length > 3) {
    if (existsSync(path)) return path
    const next = path.replace(/\s+\S+$/, '')
    if (next === path) break
    path = next
  }
  return null
}

function namedDirectory(question: string): string | null {
  const patterns = [/[A-Za-z]:\\[^\r\n"']+/g, /[A-Za-z]:\/[^\r\n"']+/g]
  for (const pattern of patterns) {
    for (const match of question.matchAll(pattern)) {
      const existing = peelExisting(match[0])
      if (!existing) continue
      const info = statSync(existing)
      return info.isDirectory() ? existing : dirname(existing)
    }
  }
  return null
}

function usableName(name: string | undefined): string | null {
  if (!name) return null
  if (SKIP_NAME.has(name.toLowerCase()) || /^\d+$/.test(name)) return null
  if (name.includes('..') || /[\\/]/.test(name)) return null
  return name
}

function pickName(question: string): string | null {
  const explicit = [
    /\b([A-Za-z][A-Za-z0-9_-]{0,40})\s+naam\s+(?:ka|ki|ke)\s+folders?\b/i,
    /\bfolders?\s+(?:ka\s+|ki\s+|ke\s+)?naam\s+["']?([A-Za-z][A-Za-z0-9_-]{0,40})["']?/i,
    /\bnaam\s+["']?([A-Za-z][A-Za-z0-9_-]{0,40})["']?\s+(?:ka|ki|ke)\s+folders?\b/i,
    /\b(?:named|name)\s+["']?([A-Za-z][A-Za-z0-9_-]{0,40})["']?/i
  ]
  for (const pattern of explicit) {
    const name = usableName(question.match(pattern)?.[1])
    if (name) return name
  }
  const loose = [
    /\bfolder\s+["']?([A-Za-z0-9_-]+)["']?/gi,
    /["']?([A-Za-z0-9_-]+)["']?\s+folders?\b/gi,
    /\bfile\s+["']?([A-Za-z0-9_.-]+)["']?/gi,
    /["']([A-Za-z0-9_.-]+)["']/g,
    /\b([A-Za-z0-9_-]+\.[A-Za-z0-9]{1,8})\b/g
  ]
  for (const pattern of loose) {
    for (const match of question.matchAll(pattern)) {
      const name = usableName(match[1])
      if (name) return name
    }
  }
  return null
}

function folderCount(question: string): number {
  if (!/\bfolders?\b/i.test(question)) return 1
  const match =
    question.match(/\b(\d{1,4})\s+folders?\b/i) || question.match(/\bfolders?\s+(\d{1,4})\b/i)
  if (match) return Math.max(1, Number(match[1]))
  if (/\bsau\b/i.test(question)) return 100
  if (/\bpachaas\b|\bpachas\b/i.test(question)) return 50
  if (/\bbees\b/i.test(question)) return 20
  if (/\bdas\b/i.test(question)) return 10
  return 1
}

function wantsCreate(question: string): boolean {
  let prose = question
  for (const pattern of [/[A-Za-z]:\\[^\r\n"']+/g, /[A-Za-z]:\/[^\r\n"']+/g]) {
    prose = prose.replace(pattern, (raw) => (peelExisting(raw) ? ' ' : raw))
  }
  return /\b(create|make|mkdir|banao|bana|banane|banaye|banaiye|banana|banae|bnana|bnao|bna)\b/i.test(prose)
}

/** A coding task needs the agent and terminal, not a single empty folder. */
function wantsProjectScaffold(question: string): boolean {
  if (/\bfolders?\b/i.test(question) && !/\b(project|react|vite|app|script|website|npm|npx)\b/i.test(question)) {
    return false
  }
  return isCodingTask(question) && !/\bfolders?\b/i.test(question)
}

/**
 * The user's own sentence is the permission.
 * Creates only a new file or folder inside a directory path they wrote.
 */
function freshFile(dir: string): string {
  const first = join(dir, 'note.txt')
  if (!existsSync(first)) return first
  for (let index = 2; index < 50; index++) {
    const next = join(dir, `note-${index}.txt`)
    if (!existsSync(next)) return next
  }
  return join(dir, `note-${Date.now()}.txt`)
}

export function tryCreateFromRequest(
  question: string,
  preferredDir?: string,
  allowed: (dir: string) => boolean = () => true
): string {
  if (!wantsCreate(question)) return ''
  if (wantsProjectScaffold(question)) return ''
  const dir = preferredDir || namedDirectory(question) || placeFolder(question)
  if (!dir || !allowed(dir)) return ''
  const named = pickName(question)
  const asFolder =
    Boolean(named) && /\bfolders?\b/i.test(question) && !/\.[A-Za-z0-9]{1,8}$/.test(named ?? '')
  if (named && (isSecretFileName(named) || /^(id_rsa|credentials\.json|secrets\.json)$/i.test(named))) {
    return 'Secret name blocked. Do not create it.'
  }
  if (asFolder || (!named && /\bfolders?\b/i.test(question))) {
    const asked = folderCount(question)
    const count = Math.min(asked, FOLDER_CREATE_CAP)
    const made: string[] = []
    let number = 1
    while (made.length < count && number < count + 500) {
      const name = count === 1 ? named || 'New Folder' : `${named || 'Folder'} ${number}`
      number += 1
      const target = join(dir, name)
      if (existsSync(target)) {
        if (count === 1) return `Already exists: ${target}. Do not overwrite it. Tell the user.`
        continue
      }
      mkdirSync(target)
      made.push(target)
    }
    if (!made.length) return `No new folder created in ${dir}.`
    rememberCreate(made[made.length - 1])
    const cap =
      asked > FOLDER_CREATE_CAP
        ? ` Asked for ${asked}. Folder create limit is ${FOLDER_CREATE_CAP}, so ${made.length} were created.`
        : ''
    return `Created ${made.length} folder${made.length === 1 ? '' : 's'} in ${dir}. First: ${made[0]}. Last: ${made[made.length - 1]}.${cap} Tell the user the count and the folder location.`
  }
  const target = named ? join(dir, named) : freshFile(dir)
  if (existsSync(target)) return `Already exists: ${target}. Do not overwrite it. Tell the user.`
  writeFileSync(target, '', 'utf8')
  rememberCreate(target)
  return `Created file ${target}. Tell the user this empty file now exists on their laptop.`
}
