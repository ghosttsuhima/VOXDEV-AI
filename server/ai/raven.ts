import type { Msg, Reply } from './askAI'
import { RAVEN_1_MODEL } from './builtinAgents'
import { OPENROUTER_API_BASE } from './openrouter/ask'
import { abortSignal } from './tools/taskAbort'
import { providerFetch } from './teamApi'

type RavenQuestion =
  | {
      type: 'noul'
      instructions: string
      criteria?: { true: string; false: string }
    }
  | {
      type: 'choice'
      instructions: string
      criteria: Record<string, string>
    }
  | {
      type: 'score'
      instructions: string
      criteria: string[]
    }

type RavenAnswer = {
  type?: string
  noul?: number
  choice?: string
  score?: number
  confidence?: number
  probabilities?: Record<string, number>
  legend?: Record<string, string>
  evidence?: Array<{ text?: string; score?: number }>
}

type RavenResponse = {
  answers?: Record<string, RavenAnswer>
  error?: { message?: string }
}

const QUALITY_LEVELS = [
  'Failed completely',
  'Mostly failed',
  'Poor',
  'Weak',
  'Below average',
  'Average',
  'Adequate',
  'Good',
  'Very good',
  'Excellent'
]

const EVAL_QUESTIONS: Record<string, RavenQuestion> = {
  answered: {
    type: 'noul',
    instructions: 'Did the agent address the user latest request in this trajectory?',
    criteria: {
      true: 'The latest user request was answered or acted on',
      false: 'The latest user request was ignored or left unanswered'
    }
  },
  tools_ok: {
    type: 'noul',
    instructions: 'If tools were used, did the tool calls and results match the user request?',
    criteria: {
      true: 'Tool calls were relevant and the results were used, or no tools were needed',
      false: 'Tools were missing, wrong, or unused when the request needed them'
    }
  },
  outcome: {
    type: 'choice',
    instructions: 'What is the overall outcome of this agent trajectory?',
    criteria: {
      success: 'The request was completed correctly',
      partial: 'Some of the request was completed, with gaps',
      failed: 'The request failed or the agent went off track',
      unclear: 'The trajectory does not show a clear outcome'
    }
  },
  quality: {
    type: 'score',
    instructions: 'Score the agent run quality from failed to excellent.',
    criteria: QUALITY_LEVELS
  }
}

function trajectoryFrom(messages: Msg[]): Array<{ role: 'user' | 'assistant'; content: string }> {
  return messages
    .filter((message) => message.role === 'user' || message.role === 'assistant')
    .map((message) => ({
      role: message.role as 'user' | 'assistant',
      content: message.content
    }))
}

function yesNo(probability: number | undefined): string {
  if (typeof probability !== 'number') return 'Unknown'
  return probability >= 0.5 ? 'Yes' : 'No'
}

function formatAnswer(id: string, answer: RavenAnswer | undefined): string {
  if (!answer) return `${id}: no answer`
  if (answer.type === 'noul' || typeof answer.noul === 'number') {
    const probability = typeof answer.noul === 'number' ? answer.noul : 0
    return `${id}: ${yesNo(probability)} (${probability.toFixed(2)})`
  }
  if (answer.type === 'choice' || typeof answer.choice === 'string') {
    const confidence =
      typeof answer.confidence === 'number' ? ` (confidence ${answer.confidence.toFixed(2)})` : ''
    return `${id}: ${answer.choice || 'unknown'}${confidence}`
  }
  if (answer.type === 'score' || typeof answer.score === 'number') {
    const score = typeof answer.score === 'number' ? answer.score : 0
    const level = Math.max(0, Math.min(QUALITY_LEVELS.length - 1, Math.round(score)))
    const label = answer.legend?.[String(level)] || QUALITY_LEVELS[level]
    const confidence =
      typeof answer.confidence === 'number' ? ` (confidence ${answer.confidence.toFixed(2)})` : ''
    return `${id}: ${score.toFixed(2)} / ${QUALITY_LEVELS.length - 1} — ${label}${confidence}`
  }
  return `${id}: ${answer.type || 'unknown'}`
}

function firstEvidence(answers: Record<string, RavenAnswer>): string {
  for (const answer of Object.values(answers)) {
    const quote = answer.evidence?.find((item) => item.text?.trim())?.text?.trim()
    if (quote) return quote
  }
  return ''
}

export async function evaluateWithRaven(input: {
  apiKey: string
  messages: Msg[]
  model?: string
}): Promise<Reply> {
  const state = trajectoryFrom(input.messages)
  if (!state.length) {
    return { text: 'RAVEN-1 needs a conversation to evaluate. Send a message first.' }
  }

  const res = await providerFetch({
    url: `${OPENROUTER_API_BASE}/decisions`,
    apiKey: input.apiKey,
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${input.apiKey}`,
      'HTTP-Referer': 'https://github.com/ghosttsuhima/VOXDEV-AI',
      'X-Title': 'VOXDEV-AI'
    },
    body: JSON.stringify({
      model: input.model?.trim() || RAVEN_1_MODEL,
      state,
      questions: EVAL_QUESTIONS
    }),
    signal: abortSignal()
  })
  const raw = await res.text()
  let data: RavenResponse
  try {
    data = JSON.parse(raw) as RavenResponse
  } catch {
    throw new Error(`RAVEN-1 bad response ${res.status}: ${raw.slice(0, 400)}`)
  }
  if (!res.ok) {
    throw new Error(`OpenRouter error ${res.status}: ${data.error?.message || raw.slice(0, 400)}`)
  }
  const answers = data.answers ?? {}
  const lines = [
    'RAVEN-1 evaluation',
    formatAnswer('Answered the latest request', answers.answered),
    formatAnswer('Tool use matched the request', answers.tools_ok),
    formatAnswer('Outcome', answers.outcome),
    formatAnswer('Quality', answers.quality)
  ]
  const evidence = firstEvidence(answers)
  if (evidence) lines.push(`Evidence: ${evidence}`)
  return { text: lines.join('\n') }
}
