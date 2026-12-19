import type { AiProvider, AskOptions, Msg, Reply } from '../askAI'
import { VOXDEV_SYSTEM } from '../rules'
import { stashFileAction } from './pending'
import { GEMINI_TOOLS, OPENAI_TOOLS, runTool, type ToolOutcome } from './runTool'

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions'
const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions'
const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta'
const MAX_ROUNDS = 8

type OpenAiCall = { id: string; name: string; arguments: string }

type OpenAiMessage = {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string | null
  tool_calls?: Array<{ id: string; type: 'function'; function: { name: string; arguments: string } }>
  tool_call_id?: string
}

function toolSystem(workspaceRoot: string): string {
  return `${VOXDEV_SYSTEM}

You can use local file tools on this machine. The open workspace is ${workspaceRoot}.
Relative paths stay inside that workspace. If the user names a full path, use that path.
list_files and read_file run immediately. write_file, create_folder, and delete_path only propose a change. The app waits for the user to approve. Never claim a write or delete already happened.
Do not read or write secrets, API keys, or .env files. Do not try to bypass Windows permissions, UAC, or antivirus. If a tool returns an access error, show that error.
If native tools are unavailable, reply with one fence:

\`\`\`tool
{"name":"read_file","path":"relative/path"}
\`\`\``
}

function parseArgs(raw: string): Record<string, unknown> {
  try {
    const value = JSON.parse(raw) as unknown
    return value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

function fenceCalls(text: string): Array<{ name: string; args: Record<string, unknown> }> {
  const calls: Array<{ name: string; args: Record<string, unknown> }> = []
  const pattern = /```tool\s*\n([\s\S]*?)```/gi
  for (const match of text.matchAll(pattern)) {
    const args = parseArgs(match[1])
    const name = typeof args.name === 'string' ? args.name : ''
    if (!name) continue
    calls.push({ name, args })
  }
  return calls
}

function stripFences(text: string): string {
  return text.replace(/```tool\s*\n[\s\S]*?```/gi, '').trim()
}

function replyFrom(text: string, action: Reply['fileAction'] | null): Reply {
  const cleaned = stripFences(text)
  if (action) return { text: cleaned || 'A file change is waiting for your approval.', fileAction: action }
  const fence = /```propose_edit\s*\n([\s\S]*?)```/i
  const match = cleaned.match(fence)
  if (!match) return { text: cleaned }
  const newContent = match[1].replace(/^\n/, '').replace(/\n$/, '')
  return { text: cleaned.replace(fence, '').trim(), newContent }
}

async function applyCalls(
  root: string,
  windowId: number,
  calls: Array<{ name: string; args: Record<string, unknown> }>,
  pending: Reply['fileAction'] | null
): Promise<{ notes: string[]; pending: Reply['fileAction'] | null }> {
  const notes: string[] = []
  let next = pending
  for (const call of calls) {
    const outcome: ToolOutcome = await runTool(root, call.name, call.args)
    if (outcome.type === 'approval') {
      next = stashFileAction(windowId, root, outcome.plan)
      notes.push(`${call.name}: Not applied. Waiting for user approval.`)
    } else {
      notes.push(`${call.name}:\n${outcome.text}`)
    }
  }
  return { notes, pending: next }
}

async function postJson(
  url: string,
  apiKey: string,
  body: unknown,
  header: 'bearer' | 'goog'
): Promise<{ status: number; data: Record<string, unknown>; raw: string }> {
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (header === 'bearer') headers.authorization = `Bearer ${apiKey}`
  else headers['x-goog-api-key'] = apiKey
  if (url.includes('openrouter.ai')) {
    headers['HTTP-Referer'] = 'https://github.com/ghosttsuhima/VOXDEV-AI'
    headers['X-Title'] = 'VOXDEV-AI'
  }
  const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) })
  const raw = await res.text()
  let data: Record<string, unknown> = {}
  try {
    data = JSON.parse(raw) as Record<string, unknown>
  } catch {
    throw new Error(`Bad AI response ${res.status}: ${raw.slice(0, 400)}`)
  }
  return { status: res.status, data, raw }
}

function errorMessage(data: Record<string, unknown>, raw: string): string {
  const err = data.error
  if (err && typeof err === 'object' && 'message' in err && typeof err.message === 'string') return err.message
  return raw.slice(0, 400)
}

function toolsRejected(status: number, message: string): boolean {
  return status === 400 && /tool|function/i.test(message)
}

function contentToText(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .map((part) => (part && typeof part === 'object' && 'text' in part && typeof part.text === 'string' ? part.text : ''))
    .join('')
}

async function runOpenAi(
  provider: Exclude<AiProvider, 'google'>,
  apiKey: string,
  model: string,
  messages: Msg[],
  root: string,
  windowId: number
): Promise<Reply> {
  const url = provider === 'groq' ? GROQ_URL : OPENROUTER_URL
  const chat: OpenAiMessage[] = [
    { role: 'system', content: toolSystem(root) },
    ...messages
      .filter((message) => message.role === 'user' || message.role === 'assistant')
      .map((message) => ({ role: message.role as 'user' | 'assistant', content: message.content }))
  ]
  let useTools = true
  let pending: Reply['fileAction'] | null = null
  let lastText = ''

  for (let round = 0; round < MAX_ROUNDS; round++) {
    const body: Record<string, unknown> = {
      model,
      messages: chat,
      temperature: 0.2,
      max_tokens: 8192
    }
    if (useTools) body.tools = OPENAI_TOOLS
    let posted = await postJson(url, apiKey, body, 'bearer')
    if (
      posted.status.toString().startsWith('2') === false &&
      useTools &&
      toolsRejected(posted.status, errorMessage(posted.data, posted.raw))
    ) {
      useTools = false
      delete body.tools
      posted = await postJson(url, apiKey, body, 'bearer')
    }
    if (posted.status < 200 || posted.status >= 300) {
      throw new Error(`${provider} error ${posted.status}: ${errorMessage(posted.data, posted.raw)}`)
    }
    const choice = (posted.data.choices as Array<{ message?: OpenAiMessage; finish_reason?: string }> | undefined)?.[0]
    const message = choice?.message
    if (!message) throw new Error(`${provider} returned an empty reply.`)
    const text = contentToText(message.content)
    lastText = text
    const native: OpenAiCall[] = (message.tool_calls ?? []).map((call) => ({
      id: call.id,
      name: call.function?.name ?? '',
      arguments: call.function?.arguments ?? '{}'
    }))
    const calls = native.length
      ? native.map((call) => ({ name: call.name, args: parseArgs(call.arguments) }))
      : fenceCalls(text)
    if (!calls.length) return replyFrom(text, pending)

    if (native.length) {
      chat.push({
        role: 'assistant',
        content: text || null,
        tool_calls: native.map((call) => ({
          id: call.id,
          type: 'function',
          function: { name: call.name, arguments: call.arguments }
        }))
      })
    }

    const applied = await applyCalls(root, windowId, calls, pending)
    pending = applied.pending
    if (native.length) {
      native.forEach((call, index) => {
        chat.push({ role: 'tool', tool_call_id: call.id, content: applied.notes[index] ?? '' })
      })
    } else {
      chat.push({ role: 'user', content: `Tool results:\n${applied.notes.join('\n\n')}` })
    }
    if (pending) break
    if (String(choice?.finish_reason || '').toLowerCase() === 'length') {
      const error = new Error('finish_reason length') as Error & { partial?: string }
      error.partial = text
      throw error
    }
  }

  if (!pending) return replyFrom(lastText, null)
  const closing = await postJson(
    url,
    apiKey,
    {
      model,
      messages: [
        ...chat,
        {
          role: 'user',
          content: 'The file change is waiting for approval. Explain it briefly. Do not call any tool.'
        }
      ],
      temperature: 0.2,
      max_tokens: 1024
    },
    'bearer'
  )
  const finalText =
    closing.status >= 200 && closing.status < 300
      ? contentToText(
          (closing.data.choices as Array<{ message?: { content?: unknown } }> | undefined)?.[0]?.message?.content
        )
      : ''
  return replyFrom(finalText, pending)
}

type GeminiPart = {
  text?: string
  functionCall?: { name?: string; args?: Record<string, unknown> }
  functionResponse?: { name: string; response: { result: string } }
}
type GeminiContent = { role: 'user' | 'model'; parts: GeminiPart[] }

async function runGemini(
  apiKey: string,
  model: string,
  messages: Msg[],
  root: string,
  windowId: number
): Promise<Reply> {
  const contents: GeminiContent[] = messages
    .filter((message) => message.role === 'user' || message.role === 'assistant')
    .map((message) => ({
      role: message.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: message.content }]
    }))
  let useTools = true
  let pending: Reply['fileAction'] | null = null
  let lastText = ''
  const url = `${GEMINI_URL}/models/${encodeURIComponent(model)}:generateContent`

  for (let round = 0; round < MAX_ROUNDS; round++) {
    const body: Record<string, unknown> = {
      systemInstruction: { parts: [{ text: toolSystem(root) }] },
      contents,
      generationConfig: { maxOutputTokens: 8192 }
    }
    if (useTools) body.tools = GEMINI_TOOLS
    let posted = await postJson(url, apiKey, body, 'goog')
    if (
      posted.status.toString().startsWith('2') === false &&
      useTools &&
      toolsRejected(posted.status, errorMessage(posted.data, posted.raw))
    ) {
      useTools = false
      delete body.tools
      posted = await postJson(url, apiKey, body, 'goog')
    }
    if (posted.status < 200 || posted.status >= 300) {
      throw new Error(`Gemini error ${posted.status}: ${errorMessage(posted.data, posted.raw)}`)
    }
    const parts =
      (
        posted.data.candidates as Array<{ content?: { parts?: GeminiPart[] }; finishReason?: string }> | undefined
      )?.[0]?.content?.parts ?? []
    const text = parts.map((part) => part.text ?? '').join('').trim()
    lastText = text
    const native = parts.filter((part) => part.functionCall?.name)
    const calls = native.length
      ? native.map((part) => ({
          name: part.functionCall?.name ?? '',
          args: part.functionCall?.args ?? {}
        }))
      : fenceCalls(text)
    if (!calls.length) return replyFrom(text, pending)

    contents.push({ role: 'model', parts: parts.length ? parts : [{ text }] })
    const applied = await applyCalls(root, windowId, calls, pending)
    pending = applied.pending
    contents.push({
      role: 'user',
      parts: applied.notes.map((note, index) => ({
        functionResponse: { name: calls[index]?.name || 'tool', response: { result: note } }
      }))
    })
    if (pending) break
  }

  if (!pending) return replyFrom(lastText, null)
  return replyFrom('This file change is waiting for your approval.', pending)
}

export async function runFileAgent(input: {
  provider: AiProvider
  apiKey: string
  model: string
  messages: Msg[]
  workspaceRoot: string
  windowId: number
  options?: AskOptions
}): Promise<Reply> {
  if (input.options?.mockLimit) {
    throw new Error('429 rate limit mock')
  }
  if (input.provider === 'google') {
    return runGemini(input.apiKey, input.model, input.messages, input.workspaceRoot, input.windowId)
  }
  return runOpenAi(
    input.provider,
    input.apiKey,
    input.model,
    input.messages,
    input.workspaceRoot,
    input.windowId
  )
}
