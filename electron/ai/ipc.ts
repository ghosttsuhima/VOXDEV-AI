import { BrowserWindow, ipcMain } from 'electron'
import { askAI, DEFAULT_GEMINI_MODEL } from './askAI'
import { appendTurn, clearHistory, getHistory } from './history'
import { buildUserPrompt, createProposedEdit, isSecretFileName, previewDiff } from './edits'
import { getDefaultModel, getGoogleApiKey, readAiConfig } from '../ai-settings/store'

export type AiAskFile = {
  name: string
  path?: string
  content: string
  version?: number
}

export type AiAskPayload = {
  question: string
  file?: AiAskFile | null
  /** UI model label or Gemini model id. */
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
  Auto: DEFAULT_GEMINI_MODEL,
  'Gemini 3.8 Flash': DEFAULT_GEMINI_MODEL,
  'Gemini 2.0 Flash': DEFAULT_GEMINI_MODEL,
  'Gemini 2.5 Flash': 'gemini-2.5-flash',
  'Gemini 2.5 Pro': 'gemini-2.5-pro',
  'gemini-3.8-flash': DEFAULT_GEMINI_MODEL,
  [DEFAULT_GEMINI_MODEL]: DEFAULT_GEMINI_MODEL
}

function resolveModel(requested?: string): string {
  const fromUi = requested?.trim()
  if (fromUi && UI_MODEL_MAP[fromUi]) return UI_MODEL_MAP[fromUi]
  if (fromUi && fromUi.startsWith('gemini-')) return fromUi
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

    const apiKey = getGoogleApiKey()
    if (!apiKey) {
      return {
        ok: false,
        error:
          'Google Gemini API key not set. Paste it in the center chat key form and click Save key (do not paste keys in chat).'
      }
    }

    let file = payload.file ?? null
    if (file && isSecretFileName(file.name)) {
      file = null
    }

    const model = resolveModel(payload.model)
    const prompt = buildUserPrompt(question, file ? { name: file.name, content: file.content } : null)
    const history = getHistory(win.id)

    try {
      const reply = await askAI([...history, { role: 'user', content: prompt }], {
        model,
        apiKey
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
