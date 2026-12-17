export const MODE_INSTRUCTION = {
  plan: 'Mode: Plan. Write a concrete implementation plan only. Do not edit files or claim that changes were already made.',
  debug:
    'Mode: Debug. Find the most likely root cause, name the file or step involved, and say how to confirm it. Do not rewrite the whole project.',
  multitask:
    'Mode: Multitask. Split the request into independent parts and answer each part in its own section.',
  ask: 'Mode: Ask. Answer the question. Do not edit files or propose a patch unless the user asks for one.'
} as const
