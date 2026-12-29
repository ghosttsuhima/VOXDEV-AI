import type { AiRule } from './types'
import text from './active/voice.md?raw'

export const voiceRule: AiRule = {
  id: 'voice',
  text
}
