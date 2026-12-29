import type { AiRule } from './types'
import text from './active/principles.md?raw'

export const principlesRule: AiRule = {
  id: 'reading-principles',
  text
}
