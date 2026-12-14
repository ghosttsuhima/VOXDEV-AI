import { BrowserWindow, ipcMain } from 'electron'
import {
  askAI,
  DEFAULT_GEMINI_MODEL,
  DEFAULT_GROQ_MODEL,
  type AiProvider
} from './askAI'
import { appendTurn, clearHistory, getHistory } from './history'
import { buildUserPrompt, createProposedEdit, isSecretFileName, previewDiff } from './edits'
import {
  getDefaultModel,
  getProviderApiKey,
  readAiConfig
} from '../ai-settings/store'

export type AiAskFile = {
  name: string
  path?: string
  content: string
  version?: number
}

export type AiAskPayload = {
  question: string
  file?: AiAskFile | null
  model?: string
  provider?: AiProvider
}

export type AiAskResult =
  | {
      ok: true
      text: string
      proposal?: {
        id: string
        fileName: string
        filePath?: string
        originalContent: string
        proposedContent: string
        version?: number
        diffPreview: string
      }
    }
  | { ok: false; error: string }

const UI_MODEL_MAP: Record<string, { provider: AiProvider; model: string }> = {
  Auto: { provider: 'groq', model: DEFAULT_GROQ_MODEL },
  'GPT OSS 120B': { provider: 'groq', model: DEFAULT_GROQ_MODEL },
  'Llama 3.3 70B': { provider: 'groq', model: DEFAULT_GROQ_MODEL },
  'Groq Llama 3.3': { provider: 'groq', model: DEFAULT_GROQ_MODEL },
  'llama-3.3-70b-versatile': { provider: 'groq', model: DEFAULT_GROQ_MODEL },
  [DEFAULT_GROQ_MODEL]: { provider: 'groq', model: DEFAULT_GROQ_MODEL },
  'Gemini 3.8 Flash': { provider: 'google', model: DEFAULT_GEMINI_MODEL },
  'Gemini 2.5 Flash': { provider: 'google', model: 'gemini-2.5-flash' },
  'Gemini 2.5 Pro': { provider: 'google', model: 'gemini-2.5-pro' },
  [DEFAULT_GEMINI_MODEL]: { provider: 'google', model: DEFAULT_GEMINI_MODEL }
}

function resolveProviderAndModel(
  requestedModel?: string,
  requestedProvider?: AiProvider
): { provider: AiProvider; model: string } {
  const config = readAiConfig()
  const fromUi = requestedModel?.trim()
  if (fromUi && UI_MODEL_MAP[fromUi]) return UI_MODEL_MAP[fromUi]
  if (fromUi?.startsWith('gemini-')) return { provider: 'google', model: fromUi }
  if (fromUi && (fromUi.includes('llama') || fromUi.includes('groq') || fromUi.includes('/'))) {
    return { provider: requestedProvider || 'groq', model: fromUi }
  }
  const provider = requestedProvider || config.provider
  const model = fromUi || config.model || getDefaultModel()
  return { provider, model }
}

export function registerAiIpc(): void {
  ipcMain.handle('ai:clear-history', (event): { ok: boolean } => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (win) clearHistory(win.id)
    return { ok: true }
  })

  ipcMain.handle('ai:ask', async (event, payload: AiAskPayload): Promise<AiAskResult> => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return { ok: false, error: 'No window' }

    const question = typeof payload?.question === 'string' ? payload.question.trim() : ''
    if (!question) return { ok: false, error: 'Empty question' }

    const { provider, model } = resolveProviderAndModel(payload.model, payload.provider)
    const apiKey = getProviderApiKey(provider)
    if (!apiKey) {
      return {
        ok: false,
        error: `${provider === 'groq' ? 'Groq' : 'Google'} API key not set. Use Add API key on the home chat block, paste in-app, then Save.`
      }
    }

    let file = payload.file ?? null
    if (file && isSecretFileName(file.name)) file = null

    const prompt = buildUserPrompt(question, file ? { name: file.name, content: file.content } : null)
    const history = getHistory(win.id)

    try {
      const reply = await askAI([...history, { role: 'user', content: prompt }], {
        provider,
        model,
        apiKey
      })
      appendTurn(
        win.id,
        { role: 'user', content: question },
        { role: 'assistant', content: reply.text || 'I proposed a file edit.' }
      )

      if (reply.newContent === undefined) return { ok: true, text: reply.text || '' }

      if (!file) {
        return {
          ok: true,
          text: [reply.text, 'Edit ke liye pehle koi file kholo.'].filter(Boolean).join('\n\n')
        }
      }

      const proposal = createProposedEdit({
        fileName: file.name,
        filePath: file.path,
        originalContent: file.content,
        proposedContent: reply.newContent,
        version: file.version
      })

      return {
        ok: true,
        text: reply.text || 'I proposed a file edit.',
        proposal: { ...proposal, diffPreview: previewDiff(file.content, reply.newContent) }
      }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })
}
