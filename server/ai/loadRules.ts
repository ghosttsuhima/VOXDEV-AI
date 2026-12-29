import { existsSync, readdirSync, readFileSync } from 'fs'
import { join } from 'path'
import { REPLY_CHECK, VOXDEV_SYSTEM } from './rules'

/** These stay in this order. Any other .md file in active/ is a new rule and loads between them. */
const CORE_FIRST = ['identity.md', 'principles.md', 'edits.md', 'summary.md']
const CORE_LAST = ['language.md', 'output.md', 'final.md']
const SKIP = new Set(['reply-check.md'])

function rulesDirs(): string[] {
  return [
    join(process.cwd(), 'server', 'ai', 'rules', 'active'),
    join(__dirname, '../../server/ai/rules/active')
  ]
}

function findRulesDir(): string | null {
  for (const dir of rulesDirs()) {
    if (existsSync(join(dir, 'output.md'))) return dir
  }
  return null
}

function readRuleFile(dir: string, name: string): string | null {
  const file = join(dir, name)
  if (!existsSync(file)) return null
  const text = readFileSync(file, 'utf8').trim()
  return text || null
}

/** Existing rules, then any new .md the user adds, then language, output, and final. */
function listRuleFiles(dir: string): string[] {
  const names = readdirSync(dir).filter((name) => name.endsWith('.md') && !SKIP.has(name))
  const known = new Set([...CORE_FIRST, ...CORE_LAST])
  const extra = names.filter((name) => !known.has(name)).sort((a, b) => a.localeCompare(b))
  const first = CORE_FIRST.filter((name) => names.includes(name))
  const last = CORE_LAST.filter((name) => names.includes(name))
  return [...first, ...extra, ...last]
}

/** Project files win. A new .md in active/ is included on the next app start. */
export function getVoxdevSystem(): string {
  const dir = findRulesDir()
  if (!dir) return VOXDEV_SYSTEM
  const parts = listRuleFiles(dir)
    .map((name) => readRuleFile(dir, name))
    .filter((text): text is string => Boolean(text))
  if (!parts.length) return VOXDEV_SYSTEM
  return parts.join('\n\n')
}

export function getReplyCheck(): string {
  const dir = findRulesDir()
  if (!dir) return REPLY_CHECK
  return readRuleFile(dir, 'reply-check.md') ?? REPLY_CHECK
}

export function loadedRuleNames(): string[] {
  const dir = findRulesDir()
  if (!dir) return ['bundled']
  return listRuleFiles(dir).filter((name) => readRuleFile(dir, name))
}
