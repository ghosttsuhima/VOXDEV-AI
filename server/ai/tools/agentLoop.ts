import type { AiProvider, Msg, Reply } from '../askAI'
import {
  TOOLCALL_FAST_MODEL,
  isFlintCodingModel,
  isGlmFlashModel,
  isIntellect4Model,
  isLfm3Model
} from '../builtinAgents'
import { getVoxdevSystem } from '../loadRules'
import { isCodingTask } from './plainTalk'
import { getPrefs } from '../../appSettings/store'
import {
  enabledGeminiTools as geminiToolsFor,
  enabledTools as toolsFor,
  runTool,
  type ToolOutcome
} from './runTool'
import { abortSignal, throwIfAborted } from './taskAbort'
import { needsWebSearch, webSearchText } from './webSearch'
import { providerFetch } from '../teamApi'

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions'
const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions'
const NVIDIA_URL = 'https://integrate.api.nvidia.com/v1/chat/completions'
const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta'

const TOOLCALL_MAX_ROUNDS = 12

const FINISH_TOOL = {
  type: 'function' as const,
  function: {
    name: 'finish',
    description:
      'Call this when no more tools are needed. Use it after the request is done, or when the user is only talking and no file or command tool applies.',
    parameters: {
      type: 'object',
      properties: {
        reason: { type: 'string', description: 'Short reason the tool loop can stop.' }
      }
    }
  }
}


type WritePlan = { path: string; original: string; content: string }

type OpenAiCall = { id: string; name: string; arguments: string }

type OpenAiMessage = {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string | null
  tool_calls?: Array<{ id: string; type: 'function'; function: { name: string; arguments: string } }>
  tool_call_id?: string
}

function toolSystem(fileTools: boolean): string {
  const prefs = getPrefs()
  const search = prefs.webSearch
    ? `Use web_search when the answer needs live web information: news, prices, weather, current docs, or a fact that may have changed. Answer from those results and name the source titles. Do not invent live facts. Do not search for a greeting.`
    : 'Web search is turned off in Settings. Do not try to search the web.'
  const web = prefs.webFetch
    ? `${search} Use web_fetch to read a specific URL the user gave, or a search result you need in full.`
    : `${search} Web fetch is turned off in Settings.`
  if (!fileTools && !prefs.webSearch) {
    if (!prefs.webFetch) return `${getVoxdevSystem()}\n\n${web}`
    return `${getVoxdevSystem()}

${web}
If native tools are unavailable, reply with one fence:

\`\`\`tool
{"name":"web_fetch","url":"https://example.com"}
\`\`\``
  }
  if (!fileTools) {
    return `${getVoxdevSystem()}

${web}
If native tools are unavailable, reply with one fence:

\`\`\`tool
{"name":"web_search","query":"search words"}
\`\`\``
  }
  return `${getVoxdevSystem()}

${web}

The user allowed work in any folder they name on this laptop, including Desktop, Program Files, and Windows.
Read, write, create, delete, and run commands there when they ask. Do not refuse because the path is outside the project.
A coding request by voice or text is permission to complete that task. Use create_folder for a new folder. Use write_file for code. Use run_command for npm, npx, node, python, pip, git, installs, builds, and project setup. Do not say the system blocked a write. Do not offer the VOXDEV project instead.
Keep using tools until the coding task is done. Do not stop after a plan, one folder, one file, or one command.
If the user asked for a React project or app, keep using tools until the official Vite React files exist, including package.json and src. Scaffold with npm create vite@latest <name> -- --template react --no-interactive, then npm install.
Do not mention a folder path unless the user asked where something is, or the prompt says a file or folder was created, read, or deleted.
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

function lastUserText(messages: Msg[]): string {
  for (let index = messages.length - 1; index >= 0; index--) {
    if (messages[index]?.role === 'user') return messages[index].content
  }
  return ''
}

function searchQuery(text: string): string {
  const withoutCheck = text.split(/\n\n\[VOXDEV reply check/i)[0] ?? text
  const parts = withoutCheck
    .split(/\n\n/)
    .map((part) => part.trim())
    .filter(Boolean)
  return (parts[parts.length - 1] || withoutCheck).trim()
}

const FINISH_TASK =
  'The user asked for a coding task. Their voice or text request is permission. Use tools now and finish the whole task. Do not only describe the steps.'

function replyFrom(text: string, write: WritePlan | null): Reply {
  const cleaned = stripFences(text)
  if (write) return { text: cleaned, writeProposal: write }
  const fence = /```propose_edit\s*\n([\s\S]*?)```/i
  const match = cleaned.match(fence)
  if (!match) return { text: cleaned }
  const newContent = match[1].replace(/^\n/, '').replace(/\n$/, '')
  return { text: cleaned.replace(fence, '').trim(), newContent }
}

async function applyCalls(
  root: string,
  calls: Array<{ name: string; args: Record<string, unknown> }>,
  write: WritePlan | null
): Promise<{ notes: string[]; write: WritePlan | null }> {
  const notes: string[] = []
  let next = write
  for (const call of calls) {
    const outcome: ToolOutcome = await runTool(root, call.name, call.args)
    if (outcome.type === 'approval') {
      next = { path: outcome.path, original: outcome.original, content: outcome.content }
      notes.push(`${call.name}: Not written. Waiting for user approval.`)
    } else {
      notes.push(`${call.name}:\n${outcome.text}`)
    }
  }
  return { notes, write: next }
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
  const res = await providerFetch({
    url,
    apiKey,
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: abortSignal()
  })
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

async function runOpenAi(
  provider: Exclude<AiProvider, 'google'>,
  apiKey: string,
  model: string,
  messages: Msg[],
  root: string,
  fileTools: boolean
): Promise<Reply> {
  const url = provider === 'groq' ? GROQ_URL : provider === 'nvidia' ? NVIDIA_URL : OPENROUTER_URL
  const chat: OpenAiMessage[] = [
    { role: 'system', content: toolSystem(fileTools) },
    ...messages
      .filter((message) => message.role === 'user' || message.role === 'assistant')
      .map((message) => ({ role: message.role as 'user' | 'assistant', content: message.content }))
  ]
  let useTools = toolsFor(fileTools).length > 0
  const MAX_ROUNDS = getPrefs().maxToolRounds
  let write: WritePlan | null = null
  let usedTools = false
  let nudged = false
  const userText = lastUserText(messages)
  const query = searchQuery(userText)
  const codingTask = fileTools && isCodingTask(userText)
  const searchAsk = needsWebSearch(query)

  for (let round = 0; round < MAX_ROUNDS; round++) {
    throwIfAborted()
    const body: Record<string, unknown> = {
      model,
      messages: chat,
      temperature: 0.2,
      max_tokens: isGlmFlashModel(model) ? 16384 : 8192
    }
    if (isLfm3Model(model) || isFlintCodingModel(model)) body.reasoning = { enabled: true }
    if (isIntellect4Model(model)) body.reasoning = { effort: 'high' }
    if (isGlmFlashModel(model)) {
      body.reasoning_effort = 'high'
      body.chat_template_kwargs = { clear_thinking: true }
    }
    if (useTools) {
      body.tools = toolsFor(fileTools)
      body.tool_choice = 'auto'
    }
    let posted = await postJson(url, apiKey, body, 'bearer')
    if (!posted.status.toString().startsWith('2') && useTools && toolsRejected(posted.status, errorMessage(posted.data, posted.raw))) {
      useTools = false
      delete body.tools
      if (searchAsk && !usedTools) {
        try {
          const results = await webSearchText(query)
          chat.push({ role: 'user', content: `Web search results:\n${results}\n\nAnswer from these results. Name the source titles.` })
          usedTools = true
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          chat.push({ role: 'user', content: `Web search failed: ${message}` })
        }
      }
      posted = await postJson(url, apiKey, body, 'bearer')
    }
    if (posted.status < 200 || posted.status >= 300) {
      throw new Error(`${provider} error ${posted.status}: ${errorMessage(posted.data, posted.raw)}`)
    }
    const choice = (posted.data.choices as Array<{ message?: OpenAiMessage }> | undefined)?.[0]?.message
    if (!choice) throw new Error(`${provider} returned an empty reply.`)
    const text =
      typeof choice.content === 'string' && choice.content.trim()
        ? choice.content
        : typeof (choice as { reasoning?: string }).reasoning === 'string'
          ? (choice as { reasoning?: string }).reasoning || ''
          : typeof (choice as { reasoning_content?: string }).reasoning_content === 'string'
            ? (choice as { reasoning_content?: string }).reasoning_content || ''
            : ''
    const native: OpenAiCall[] = (choice.tool_calls ?? []).map((call) => ({
      id: call.id,
      name: call.function?.name ?? '',
      arguments: call.function?.arguments ?? '{}'
    }))
    const calls = native.length
      ? native.map((call) => ({ name: call.name, args: parseArgs(call.arguments) }))
      : fenceCalls(text)
    if (!calls.length) {
      if (searchAsk && !usedTools && !nudged) {
        nudged = true
        chat.push({ role: 'assistant', content: text || 'I will search the web.' })
        chat.push({ role: 'user', content: 'Use web_search now, then answer from those results.' })
        continue
      }
      if (searchAsk && !usedTools && nudged) {
        try {
          const results = await webSearchText(query)
          chat.push({ role: 'assistant', content: text || 'Search results are in.' })
          chat.push({
            role: 'user',
            content: `Web search results:\n${results}\n\nAnswer from these results. Name the source titles.`
          })
          usedTools = true
          continue
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          return replyFrom(`${text}\n\nWeb search failed: ${message}`.trim(), write)
        }
      }
      if (codingTask && !usedTools && !nudged) {
        nudged = true
        chat.push({ role: 'assistant', content: text || 'I will start the task.' })
        chat.push({ role: 'user', content: FINISH_TASK })
        continue
      }
      return replyFrom(text, write)
    }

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

    const applied = await applyCalls(root, calls, write)
    usedTools = true
    write = applied.write
    if (native.length) {
      native.forEach((call, index) => {
        chat.push({ role: 'tool', tool_call_id: call.id, content: applied.notes[index] ?? '' })
      })
    } else {
      chat.push({ role: 'user', content: `Tool results:\n${applied.notes.join('\n\n')}` })
    }
    if (write) break
  }

  if (!write) return { text: '' }
  const closing = await postJson(
    url,
    apiKey,
    {
      model,
      messages: [
        ...chat,
        {
          role: 'user',
          content: 'The write is waiting for approval. Explain the change briefly. Do not call any tool.'
        }
      ],
      temperature: 0.2,
      max_tokens: 1024
    },
    'bearer'
  )
  const finalText =
    closing.status >= 200 && closing.status < 300
      ? ((closing.data.choices as Array<{ message?: { content?: string } }> | undefined)?.[0]?.message?.content ?? '')
      : ''
  return replyFrom(finalText, write)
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
  fileTools: boolean
): Promise<Reply> {
  const contents: GeminiContent[] = messages
    .filter((message) => message.role === 'user' || message.role === 'assistant')
    .map((message) => ({
      role: message.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: message.content }]
    }))
  let useTools = toolsFor(fileTools).length > 0
  const MAX_ROUNDS = getPrefs().maxToolRounds
  let write: WritePlan | null = null
  let usedTools = false
  let nudged = false
  const userText = lastUserText(messages)
  const query = searchQuery(userText)
  const codingTask = fileTools && isCodingTask(userText)
  const searchAsk = needsWebSearch(query)
  const url = `${GEMINI_URL}/models/${encodeURIComponent(model)}:generateContent`

  for (let round = 0; round < MAX_ROUNDS; round++) {
    throwIfAborted()
    const body: Record<string, unknown> = {
      systemInstruction: { parts: [{ text: toolSystem(fileTools) }] },
      contents,
      generationConfig: { maxOutputTokens: 8192 }
    }
    if (useTools) body.tools = geminiToolsFor(fileTools)
    let posted = await postJson(url, apiKey, body, 'goog')
    if (!posted.status.toString().startsWith('2') && useTools && toolsRejected(posted.status, errorMessage(posted.data, posted.raw))) {
      useTools = false
      delete body.tools
      if (searchAsk && !usedTools) {
        try {
          const results = await webSearchText(query)
          contents.push({
            role: 'user',
            parts: [{ text: `Web search results:\n${results}\n\nAnswer from these results. Name the source titles.` }]
          })
          usedTools = true
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          contents.push({ role: 'user', parts: [{ text: `Web search failed: ${message}` }] })
        }
      }
      posted = await postJson(url, apiKey, body, 'goog')
    }
    if (posted.status < 200 || posted.status >= 300) {
      throw new Error(`Gemini error ${posted.status}: ${errorMessage(posted.data, posted.raw)}`)
    }
    const parts =
      (
        posted.data.candidates as Array<{ content?: { parts?: GeminiPart[] } }> | undefined
      )?.[0]?.content?.parts ?? []
    const text = parts.map((part) => part.text ?? '').join('').trim()
    const native = parts.filter((part) => part.functionCall?.name)
    const calls = native.length
      ? native.map((part) => ({
          name: part.functionCall?.name ?? '',
          args: part.functionCall?.args ?? {}
        }))
      : fenceCalls(text)
    if (!calls.length) {
      if (searchAsk && !usedTools && !nudged) {
        nudged = true
        contents.push({ role: 'model', parts: [{ text: text || 'I will search the web.' }] })
        contents.push({ role: 'user', parts: [{ text: 'Use web_search now, then answer from those results.' }] })
        continue
      }
      if (searchAsk && !usedTools && nudged) {
        try {
          const results = await webSearchText(query)
          contents.push({ role: 'model', parts: [{ text: text || 'Search results are in.' }] })
          contents.push({
            role: 'user',
            parts: [{ text: `Web search results:\n${results}\n\nAnswer from these results. Name the source titles.` }]
          })
          usedTools = true
          continue
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          return replyFrom(`${text}\n\nWeb search failed: ${message}`.trim(), write)
        }
      }
      if (codingTask && !usedTools && !nudged) {
        nudged = true
        contents.push({ role: 'model', parts: [{ text: text || 'I will start the task.' }] })
        contents.push({ role: 'user', parts: [{ text: FINISH_TASK }] })
        continue
      }
      return replyFrom(text, write)
    }

    contents.push({ role: 'model', parts: parts.length ? parts : [{ text }] })
    const applied = await applyCalls(root, calls, write)
    usedTools = true
    write = applied.write
    contents.push({
      role: 'user',
      parts: applied.notes.map((note, index) => ({
        functionResponse: { name: calls[index]?.name || 'tool', response: { result: note } }
      }))
    })
    if (write) break
  }

  if (!write) return { text: '' }
  return replyFrom('Yeh file change approval ka wait kar raha hai.', write)
}

export async function runFileAgent(input: {
  provider: AiProvider
  apiKey: string
  model: string
  messages: Msg[]
  workspaceRoot: string
  fileTools?: boolean
}): Promise<Reply> {
  const fileTools = input.fileTools !== false
  if (input.provider === 'google') {
    return runGemini(input.apiKey, input.model, input.messages, input.workspaceRoot, fileTools)
  }
  return runOpenAi(input.provider, input.apiKey, input.model, input.messages, input.workspaceRoot, fileTools)
}

/** ScaleDown Toolcall models: one schema-valid tool call per round, never free text. */
export async function runToolcallAgent(input: {
  apiKey: string
  messages: Msg[]
  workspaceRoot: string
  model?: string
}): Promise<Reply & { notes: string[] }> {
  const model = input.model?.trim() || TOOLCALL_FAST_MODEL
  const chat: OpenAiMessage[] = [
    {
      role: 'system',
      content:
        `Select exactly one tool for the latest user request.${getPrefs().webSearch ? ' Use web_search for live web facts.' : ''} Use file and command tools when work is needed. Call finish when the request is done or no tool applies.`
    },
    ...input.messages
      .filter((message) => message.role === 'user' || message.role === 'assistant')
      .map((message) => ({ role: message.role as 'user' | 'assistant', content: message.content }))
  ]
  let write: WritePlan | null = null
  const notes: string[] = []

  for (let round = 0; round < TOOLCALL_MAX_ROUNDS; round++) {
    throwIfAborted()
    let posted: { status: number; data: Record<string, unknown>; raw: string } | null = null
    let lastPostError = ''
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        posted = await postJson(
          OPENROUTER_URL,
          input.apiKey,
          {
            model,
            messages: chat,
            tools: [...toolsFor(true), FINISH_TOOL],
            tool_choice: 'auto'
          },
          'bearer'
        )
        const gateway =
          posted.status === 502 ||
          posted.status === 504 ||
          /error code: 50[24]/i.test(posted.raw) ||
          Boolean(posted.data.error && /50[24]|timeout/i.test(errorMessage(posted.data, posted.raw)))
        if (gateway && attempt === 0) {
          lastPostError = errorMessage(posted.data, posted.raw)
          posted = null
          continue
        }
        break
      } catch (error) {
        lastPostError = error instanceof Error ? error.message : String(error)
        if (attempt === 0 && /504|502|timeout|Bad AI response/i.test(lastPostError)) continue
        throw error
      }
    }
    if (!posted) throw new Error(`openrouter error 504: ${lastPostError || 'Toolcall gateway timeout.'}`)
    if (posted.status < 200 || posted.status >= 300) {
      throw new Error(`openrouter error ${posted.status}: ${errorMessage(posted.data, posted.raw)}`)
    }
    if (posted.data.error) {
      throw new Error(`openrouter error ${posted.status}: ${errorMessage(posted.data, posted.raw)}`)
    }
    const choice = (posted.data.choices as Array<{ message?: OpenAiMessage }> | undefined)?.[0]?.message
    if (!choice) throw new Error(`${model} returned an empty reply: ${posted.raw.slice(0, 300)}`)
    const native: OpenAiCall[] = (choice.tool_calls ?? [])
      .slice(0, 1)
      .map((call) => ({
        id: call.id,
        name: call.function?.name ?? '',
        arguments: call.function?.arguments ?? '{}'
      }))
    if (!native.length || !native[0]?.name) {
      throw new Error(`${model} returned no tool call.`)
    }
    const call = native[0]
    chat.push({
      role: 'assistant',
      content: null,
      tool_calls: [
        {
          id: call.id,
          type: 'function',
          function: { name: call.name, arguments: call.arguments }
        }
      ]
    })
    if (call.name === 'finish') {
      notes.push('finish: Tool loop stopped.')
      break
    }
    const applied = await applyCalls(
      input.workspaceRoot,
      [{ name: call.name, args: parseArgs(call.arguments) }],
      write
    )
    write = applied.write
    notes.push(...applied.notes)
    chat.push({ role: 'tool', tool_call_id: call.id, content: applied.notes[0] ?? '' })
    if (write) break
  }

  const text = notes.join('\n\n')
  if (write) return { ...replyFrom(text, write), notes }
  return { text, notes }
}
