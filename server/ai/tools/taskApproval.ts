import {
  isChatCodeRequest,
  isCodingTask,
  isPlainTalk,
  isProjectCreateRequest,
  isProjectShowRequest
} from './plainTalk'

const READ_ONLY =
  /\b(padho|padh|read|dikhao|dikha|list|search|kya hai|what is| batao|bata)\b/i

const MUTATE =
  /\b(banao|bana|banaye|create|make|mkdir|write|likho|likh|delete|hatao|hata|remove|mitao|install|npm|npx|run|chalao|project|fix|implement|refactor|scaffold)\b/i

/** Create, write, delete, and coding commands wait for approval. Reads do not. */
export function needsApproval(question: string): boolean {
  const text = question.trim()
  if (
    !text ||
    isPlainTalk(text) ||
    isChatCodeRequest(text) ||
    isProjectCreateRequest(text) ||
    isProjectShowRequest(text)
  ) {
    return false
  }
  if (READ_ONLY.test(text) && !MUTATE.test(text)) return false
  return MUTATE.test(text) || isCodingTask(text)
}

export function isApproveReply(question: string): boolean {
  return /^(haan|han|ha|yes|ok|okay|approve|approved|kar do|kardo|krdo|theek|thik|theek hai|thik hai)\b/i.test(
    question.trim()
  )
}

export function isRejectReply(question: string): boolean {
  return /^(nahi|nahin|no|reject|cancel|mat|mat karo|rehne do)\b/i.test(question.trim())
}

export function approvalText(question: string, path: string): string {
  return [
    'Yeh task abhi start nahi hua.',
    `Path: ${path}`,
    `Kaam: ${question}`,
    'Approve dabao, ya voice/text mein "haan" bolo. Reject ke liye "nahi" bolo.'
  ].join('\n')
}
