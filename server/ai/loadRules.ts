import { existsSync, readdirSync, readFileSync, statSync } from 'fs'
import { join } from 'path'
import { REPLY_CHECK, VOXDEV_SYSTEM } from './rules'
import { getPrefs } from '../appSettings/store'
import { policyRoot } from './tools/policy'
import type { RuleFile } from '../../shared/appPrefs'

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

function readOptionalRule(root: string, name: string): RuleFile | null {
  const path = join(root, name)
  try {
    if (!existsSync(path) || !statSync(path).isFile()) return null
    const text = readFileSync(path, 'utf8').trim().slice(0, 6000)
    return text ? { name, path, text } : null
  } catch {
    return null
  }
}

function rulesInDir(root: string, folder: string): string[] {
  try {
    return readdirSync(join(root, folder))
      .filter((name) => /\.mdc?$/i.test(name))
      .sort()
      .slice(0, 10)
      .map((name) => `${folder}/${name}`)
  } catch {
    return []
  }
}

export function projectRuleFiles(root: string): RuleFile[] {
  if (!root) return []
  const prefs = getPrefs()
  const names: string[] = []
  if (prefs.projectRules) names.push('.voxdevrules', ...rulesInDir(root, '.voxdev/rules'))
  if (prefs.thirdPartyConfigs) {
    names.push('AGENTS.md', 'CLAUDE.md', '.cursorrules', '.windsurfrules', ...rulesInDir(root, '.cursor/rules'))
  }
  return names.map((name) => readOptionalRule(root, name)).filter((rule): rule is RuleFile => !!rule)
}

export function builtinRules(): RuleFile[] {
  const dir = findRulesDir()
  if (!dir) return [{ name: 'bundled', path: '', text: VOXDEV_SYSTEM }]
  return listRuleFiles(dir)
    .map((name) => ({ name, path: join(dir, name), text: readRuleFile(dir, name) ?? '' }))
    .filter((rule) => rule.text)
}

/** Built-in rules, then the user's own rules and project rules from Settings. */
export function getVoxdevSystem(): string {
  const custom = [
    ...getPrefs()
      .userRules.filter((rule) => rule.enabled && rule.text.trim())
      .map((rule) => rule.text.trim()),
    ...projectRuleFiles(policyRoot()).map((rule) => `From ${rule.name}:\n${rule.text}`)
  ]
  const base = builtinSystem()
  if (!custom.length) return base
  return `${base}\n\n# User rules\nFollow these rules from the user. They take priority over the style rules above.\n\n${custom.join('\n\n').slice(0, 16000)}`
}

/** Project files win. A new .md in active/ is included on the next app start. */
function builtinSystem(): string {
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
  const check = (dir && readRuleFile(dir, 'reply-check.md')) || REPLY_CHECK
  const hasCustom =
    getPrefs().userRules.some((rule) => rule.enabled && rule.text.trim()) ||
    projectRuleFiles(policyRoot()).length > 0
  return hasCustom ? `${check}\nUser rules in the system prompt override this check where they conflict.` : check
}

export function loadedRuleNames(): string[] {
  const dir = findRulesDir()
  if (!dir) return ['bundled']
  return listRuleFiles(dir).filter((name) => readRuleFile(dir, name))
}
