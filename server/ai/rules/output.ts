import type { AiRule } from './types'
import text from './active/output.md?raw'

export const outputRule: AiRule = {
  id: 'output',
  text
}
