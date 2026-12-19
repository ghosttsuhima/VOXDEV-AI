import { codingRule } from './coding'
import { editRule } from './edits'
import { identityRule } from './identity'
import { languageRule } from './language'
import { outputRule } from './output'
import { principlesRule } from './principles'
import { summaryRule } from './summary'
import type { AiRule } from './types'

export type { AiRule }
export { MODE_INSTRUCTION } from './modes'

/** Add a new training file under this folder, then put it in this list. */
export const AI_RULES: AiRule[] = [
  identityRule,
  languageRule,
  outputRule,
  principlesRule,
  editRule,
  summaryRule
]

export const VOXDEV_SYSTEM = AI_RULES.map((rule) => rule.text.trim()).join('\n\n')

export const VOXDEV_CODING_SYSTEM = `${VOXDEV_SYSTEM}\n\n${codingRule.text.trim()}`
