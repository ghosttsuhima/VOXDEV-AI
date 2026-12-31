import { ownCodebaseRoot } from './codebase'
import { runCommand } from './runCommand'
import { webSearchText } from './webSearch'
import { webFetchText } from './webFetch'
import { approveWrite, recordTool } from './policy'
import { getPrefs } from '../../appSettings/store'
import {
  applyApprovedWrite,
  createFolder,
  deleteAllowed,
  listFiles,
  planWrite,
  readTextFile,
  searchFiles,
  ToolError
} from './workspaceFs'

export type ToolArgs = Record<string, unknown>

export type ToolOutcome =
  | { type: 'result'; text: string }
  | { type: 'approval'; path: string; original: string; content: string }

function str(args: ToolArgs, key: string): string {
  const value = args[key]
  return typeof value === 'string' ? value : ''
}

export async function runTool(root: string, name: string, args: ToolArgs): Promise<ToolOutcome> {
  const outcome = await executeTool(root, name, args)
  recordTool(name, args, outcome.type === 'result' ? outcome.text : 'Waiting for approval')
  return outcome
}

async function executeTool(root: string, name: string, args: ToolArgs): Promise<ToolOutcome> {
  try {
    if (name === 'list_files') return { type: 'result', text: await listFiles(root, str(args, 'path') || '.') }
    if (name === 'read_file') return { type: 'result', text: await readTextFile(root, str(args, 'path')) }
    if (name === 'search_files') {
      return { type: 'result', text: await searchFiles(root, str(args, 'query'), str(args, 'path') || '.') }
    }
    if (name === 'create_folder') {
      return { type: 'result', text: await createFolder(root, str(args, 'path')) }
    }
    if (name === 'write_file') {
      const planned = await planWrite(root, str(args, 'path'), str(args, 'content'))
      await approveWrite(root, planned.path)
      await applyApprovedWrite(root, planned.path, planned.content)
      return { type: 'result', text: `Wrote ${planned.path}` }
    }
    if (name === 'delete') {
      return { type: 'result', text: await deleteAllowed(root, str(args, 'path') || '.', [ownCodebaseRoot()]) }
    }
    if (name === 'run_command') {
      return { type: 'result', text: await runCommand(root, str(args, 'command'), str(args, 'cwd') || undefined) }
    }
    if (name === 'web_search') {
      return { type: 'result', text: await webSearchText(str(args, 'query')) }
    }
    if (name === 'web_fetch') {
      return { type: 'result', text: await webFetchText(str(args, 'url')) }
    }
    return { type: 'result', text: `Unknown tool: ${name}` }
  } catch (error) {
    const message = error instanceof ToolError || error instanceof Error ? error.message : String(error)
    return { type: 'result', text: `Error: ${message}` }
  }
}

export const OPENAI_TOOLS = [
  {
    type: 'function' as const,
    function: {
      name: 'list_files',
      description: 'List one folder. path can be relative to the task folder, or a full path the user named, including Desktop.',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string', description: 'Relative folder. Default .' } }
      }
    }
  },
  {
    type: 'function' as const,
    function: {
      name: 'read_file',
      description: 'Read a text file. path can be relative to the task folder, or a full path the user named.',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string' } },
        required: ['path']
      }
    }
  },
  {
    type: 'function' as const,
    function: {
      name: 'search_files',
      description: 'Search text in workspace files. Skips secrets, dependencies, and build folders.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string' },
          path: { type: 'string', description: 'Optional relative folder' }
        },
        required: ['query']
      }
    }
  },
  {
    type: 'function' as const,
    function: {
      name: 'create_folder',
      description:
        'Create one folder on this PC. path can be a name inside the task folder or any full path, including Desktop, Program Files, or Windows. Saves immediately.',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string', description: 'Folder name or full path.' } },
        required: ['path']
      }
    }
  },
  {
    type: 'function' as const,
    function: {
      name: 'write_file',
      description:
        'Write a file inside the folder the user named, including Desktop or another full path they gave. Saves immediately. No count limit.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string' },
          content: { type: 'string', description: 'Complete file contents' }
        },
        required: ['path', 'content']
      }
    }
  },
  {
    type: 'function' as const,
    function: {
      name: 'delete',
      description:
        'Delete the file or folder the user named, anywhere on this PC. Use . for the task folder. A named folder inside Desktop, Windows, or Program Files is deleted. The drive root, user home, Desktop itself, Documents, Downloads, and the VOXDEV project root are not deleted as a whole.',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string', description: 'Relative path. Use . for the task folder.' } },
        required: ['path']
      }
    }
  },
  {
    type: 'function' as const,
    function: {
      name: 'run_command',
      description:
        'Run one CMD or terminal command in the task folder. Use this for any coding task: npm, npx, node, python, pip, git, Vite, installs, builds, and project setup. cwd can be the task folder or a folder inside it. Returns exit code, stdout, and stderr.',
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string', description: 'The full command to run, for example npm create vite@latest demo -- --template react --no-interactive' },
          cwd: { type: 'string', description: 'Folder to run in. Default is the task folder.' }
        },
        required: ['command']
      }
    }
  },
  {
    type: 'function' as const,
    function: {
      name: 'web_search',
      description:
        'Search the live web from this Electron app with DuckDuckGo. Use this for current facts, news, prices, weather, docs, and anything that may have changed. Do not use it for a greeting.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'The search query.' }
        },
        required: ['query']
      }
    }
  },
  {
    type: 'function' as const,
    function: {
      name: 'web_fetch',
      description: 'Fetch the text content of one public http or https URL.',
      parameters: {
        type: 'object',
        properties: {
          url: { type: 'string', description: 'The full URL.' }
        },
        required: ['url']
      }
    }
  }
]

/** Tools the current settings allow. */
export function enabledTools(fileTools: boolean): typeof OPENAI_TOOLS {
  const prefs = getPrefs()
  return OPENAI_TOOLS.filter((tool) => {
    if (tool.function.name === 'web_search') return prefs.webSearch
    if (tool.function.name === 'web_fetch') return prefs.webFetch
    return fileTools
  })
}

export function enabledGeminiTools(fileTools: boolean): Array<{
  functionDeclarations: Array<{ name: string; description: string; parameters: object }>
}> {
  return [
    {
      functionDeclarations: enabledTools(fileTools).map((tool) => ({
        name: tool.function.name,
        description: tool.function.description,
        parameters: tool.function.parameters
      }))
    }
  ]
}
