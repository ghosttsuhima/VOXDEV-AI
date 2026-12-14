import { BrowserWindow, ipcMain } from 'electron'
import { askAI, DEFAULT_OLLAMA_MODEL } from './askAI'
import { appendTurn, clearHistory, getHistory } from './history'
import { buildUserPrompt, createProposedEdit, isSecretFileName, previewDiff } from './edits'
import { getDefaultModel, readAiConfig } from '../ai-settings/store'

export type AiAskFile = {
  name: string
  path?: string
  content: string
  version?: number
}

export type AiAskPayload = {
  question: string
  file?: AiAskFile | null
  /** UI model label or Ollama model id. */
  model?: string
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

const UI_MODEL_MAP: Record<string, string> = {
  Auto: DEFAULT_OLLAMA_MODEL,
  'Composer 2.5': DEFAULT_OLLAMA_MODEL,
  'Sonnet 4.5': DEFAULT_OLLAMA_MODEL,
  'Kimi K3.1 Pro': DEFAULT_OLLAMA_MODEL,
  [DEFAULT_OLLAMA_MODEL]: DEFAULT_OLLAMA_MODEL
}

function resolveModel(requested?: string): string {
  const fromUi = requested?.trim()
  if (fromUi && UI_MODEL_MAP[fromUi]) return UI_MODEL_MAP[fromUi]
  if (fromUi && fromUi.includes(':')) return fromUi
  if (fromUi && !['Auto', 'Composer 2.5', 'Sonnet 4.5'].includes(fromUi)) return fromUi
  const stored = readAiConfig().model
  return stored || getDefaultModel()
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

    let file = payload.file ?? null
    if (file && isSecretFileName(file.name)) {
      file = null
    }

    const config = readAiConfig()
    const model = resolveModel(payload.model)
    const prompt = buildUserPrompt(question, file ? { name: file.name, content: file.content } : null)
    const history = getHistory(win.id)

    try {
      const reply = await askAI([...history, { role: 'user', content: prompt }], {
        model,
        baseUrl: config.ollamaBaseUrl
      })
      appendTurn(
        win.id,
        { role: 'user', content: question },
        { role: 'assistant', content: reply.text || 'I proposed a file edit.' }
      )

      if (reply.newContent === undefined) {
        return { ok: true, text: reply.text || '' }
      }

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
        proposal: {
          ...proposal,
          diffPreview: previewDiff(file.content, reply.newContent)
        }
      }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })
}
