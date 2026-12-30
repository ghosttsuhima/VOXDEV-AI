import type { Msg, Reply } from './askAI'
import { LINGDT_MODEL } from './builtinAgents'
import { OPENROUTER_API_BASE } from './openrouter/ask'
import { abortSignal } from './tools/taskAbort'
import { providerFetch } from './teamApi'

type LingdtAnswer = {
  type?: string
  noul?: number
  choice?: string
  score?: number
  choices?: string[]
  value?: string | number | null
  confidence?: number
  probabilities?: Record<string, number>
  legend?: Record<string, string>
}

type LingdtResponse = {
  answers?: Record<string, LingdtAnswer>
  error?: { message?: string }
}

const RISK_LEVELS = ['Low', 'Guarded', 'Moderate', 'High', 'Critical']
const MAX_STATE_CHARS = 80000

const DECISION_QUESTIONS = {
  is_coding: {
    type: 'noul' as const,
    instructions: 'Is this request about code, files, bugs, or software work?',
    criteria: {
      true: 'The text is about software, code, files, or a coding task',
      false: 'The text is ordinary conversation or unrelated to software'
    }
  },
  has_risk: {
    type: 'noul' as const,
    instructions: 'Does this text show a bug, failure, security risk, or broken behavior?',
    criteria: {
      true: 'A bug, failure, risk, or broken behavior is present',
      false: 'No clear bug, failure, or risk is present'
    }
  },
  kind: {
    type: 'choice' as const,
    instructions: 'What kind of request is this?',
    criteria: {
      code: 'Code, debugging, files, or implementation',
      question: 'A question that wants an explanation',
      command: 'An instruction to do something',
      other: 'Anything else'
    }
  },
  risk: {
    type: 'score' as const,
    instructions: 'Score the risk or severity of the described problem.',
    criteria: RISK_LEVELS
  },
  topics: {
    type: 'multi_choice' as const,
    instructions: 'Which topics apply to this text?',
    criteria: {
      code: 'Source code or repository work',
      files: 'Files, folders, or paths',
      error: 'Errors, bugs, or failures',
      voice: 'Voice, microphone, or speech',
      other: 'Any other topic'
    }
  }
}

const EXTRACT_QUESTIONS = {
  intent: {
    type: 'extract_text' as const,
    instructions: 'The user intent or requested action'
  },
  path: {
    type: 'extract_text' as const,
    instructions: 'Any file, folder, or path named in the text'
  },
  error_text: {
    type: 'extract_text' as const,
    instructions: 'Any error message or failure text'
  }
}

function stateFrom(messages: Msg[], fileText?: string): string {
  const lines = messages
    .filter((message) => message.role === 'user' || message.role === 'assistant')
    .map((message) => `${message.role}: ${message.content}`)
  if (fileText?.trim()) lines.push(`file:\n${fileText.trim()}`)
  const text = lines.join('\n\n').trim()
  return text.length > MAX_STATE_CHARS ? text.slice(-MAX_STATE_CHARS) : text
}

function yesNo(probability: number | undefined): string {
  if (typeof probability !== 'number') return 'Unknown'
  return probability >= 0.5 ? 'Yes' : 'No'
}

function formatAnswer(id: string, answer: LingdtAnswer | undefined): string {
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
  if (answer.type === 'multi_choice' || Array.isArray(answer.choices)) {
    const picked = answer.choices?.length ? answer.choices.join(', ') : 'none'
    const confidence =
      typeof answer.confidence === 'number' ? ` (confidence ${answer.confidence.toFixed(2)})` : ''
    return `${id}: ${picked}${confidence}`
  }
  if (answer.type === 'score' || typeof answer.score === 'number') {
    const score = typeof answer.score === 'number' ? answer.score : 0
    const level = Math.max(0, Math.min(RISK_LEVELS.length - 1, Math.round(score)))
    const label = answer.legend?.[String(level)] || RISK_LEVELS[level]
    const confidence =
      typeof answer.confidence === 'number' ? ` (confidence ${answer.confidence.toFixed(2)})` : ''
    return `${id}: ${score.toFixed(2)} / ${RISK_LEVELS.length - 1} — ${label}${confidence}`
  }
  if (answer.type?.startsWith('extract_') || answer.value !== undefined) {
    const value = answer.value == null || answer.value === '' ? 'none' : String(answer.value)
    const confidence =
      typeof answer.confidence === 'number' ? ` (confidence ${answer.confidence.toFixed(2)})` : ''
    return `${id}: ${value}${confidence}`
  }
  return `${id}: ${answer.type || 'unknown'}`
}

async function postDecisions(
  apiKey: string,
  model: string,
  state: string,
  questions: Record<string, unknown>
): Promise<{ ok: boolean; status: number; data: LingdtResponse; raw: string }> {
  const res = await providerFetch({
    url: `${OPENROUTER_API_BASE}/decisions`,
    apiKey,
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${apiKey}`,
      'HTTP-Referer': 'https://github.com/ghosttsuhima/VOXDEV-AI',
      'X-Title': 'VOXDEV-AI'
    },
    body: JSON.stringify({ model, state, questions }),
    signal: abortSignal()
  })
  const raw = await res.text()
  let data: LingdtResponse
  try {
    data = JSON.parse(raw) as LingdtResponse
  } catch {
    throw new Error(`LingDT bad response ${res.status}: ${raw.slice(0, 400)}`)
  }
  return { ok: res.ok, status: res.status, data, raw }
}

export async function evaluateWithLingdt(input: {
  apiKey: string
  messages: Msg[]
  fileText?: string
  model?: string
}): Promise<Reply> {
  const state = stateFrom(input.messages, input.fileText)
  if (!state) {
    return { text: 'LingDT Decision Fast needs text or code to judge. Send a message first.' }
  }
  const model = input.model?.trim() || LINGDT_MODEL
  let result = await postDecisions(input.apiKey, model, state, {
    ...DECISION_QUESTIONS,
    ...EXTRACT_QUESTIONS
  })
  if (!result.ok && result.status === 400) {
    result = await postDecisions(input.apiKey, model, state, DECISION_QUESTIONS)
  }
  if (!result.ok) {
    throw new Error(
      `OpenRouter error ${result.status}: ${result.data.error?.message || result.raw.slice(0, 400)}`
    )
  }
  const answers = result.data.answers ?? {}
  const lines = [
    'LingDT Decision Fast',
    formatAnswer('Coding or software request', answers.is_coding),
    formatAnswer('Bug or risk present', answers.has_risk),
    formatAnswer('Request kind', answers.kind),
    formatAnswer('Risk', answers.risk),
    formatAnswer('Topics', answers.topics)
  ]
  if (answers.intent || answers.path || answers.error_text) {
    lines.push(formatAnswer('Intent', answers.intent))
    lines.push(formatAnswer('Path', answers.path))
    lines.push(formatAnswer('Error text', answers.error_text))
  }
  return { text: lines.join('\n') }
}
