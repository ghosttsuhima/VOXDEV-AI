import { editRule } from './edits'
import { identityRule } from './identity'
import { languageRule } from './language'
import { outputRule } from './output'
import { principlesRule } from './principles'
import { summaryRule } from './summary'
import { voiceRule } from './voice'
import finalText from './active/final.md?raw'
import replyCheckText from './active/reply-check.md?raw'
import type { AiRule } from './types'

export type { AiRule }
export { MODE_INSTRUCTION } from './modes'

/** Bundled fallback. A new rule only needs a .md file in active/. The app loads every
 *  .md there on startup. reply-check.md stays off this list. language, output, and final stay last. */
export const AI_RULES: AiRule[] = [
  identityRule,
  principlesRule,
  editRule,
  summaryRule,
  voiceRule,
  languageRule,
  outputRule
]

export const FINAL_CHECK = finalText.trim()

export const VOXDEV_SYSTEM = [...AI_RULES.map((rule) => rule.text.trim()), FINAL_CHECK].join('\n\n')

/** Repeated on the latest user turn so the model cannot skip the rules. */
export const REPLY_CHECK = replyCheckText.trim()
