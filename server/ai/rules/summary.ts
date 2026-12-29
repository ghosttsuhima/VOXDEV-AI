import type { AiRule } from './types'
import text from './active/summary.md?raw'

export const summaryRule: AiRule = {
  id: 'summary-report',
  text
}
