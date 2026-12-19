import { planCommand, type PlannedCommand } from './command'
import {
  listFiles,
  planDelete,
  planMkdir,
  planWrite,
  readTextFile,
  ToolError,
  type PlannedFileAction
} from './workspaceFs'

export type ToolArgs = Record<string, unknown>

export type ToolOutcome =
  | { type: 'result'; text: string }
  | { type: 'approval'; plan: PlannedFileAction }
  | { type: 'command'; plan: PlannedCommand }

function str(args: ToolArgs, key: string): string {
  const value = args[key]
  return typeof value === 'string' ? value : ''
}

export async function runTool(root: string, name: string, args: ToolArgs): Promise<ToolOutcome> {
  try {
    let outcome: ToolOutcome
    if (name === 'list_files') outcome = { type: 'result', text: await listFiles(root, str(args, 'path') || '.') }
    else if (name === 'read_file') outcome = { type: 'result', text: await readTextFile(root, str(args, 'path')) }
    else if (name === 'write_file') {
      outcome = { type: 'approval', plan: await planWrite(root, str(args, 'path'), str(args, 'content')) }
    } else if (name === 'create_folder') {
      outcome = { type: 'approval', plan: await planMkdir(root, str(args, 'path')) }
    } else if (name === 'delete_path' || name === 'delete') {
      outcome = { type: 'approval', plan: await planDelete(root, str(args, 'path')) }
    } else if (name === 'run_terminal' || name === 'run_command') {
      outcome = {
        type: 'command',
        plan: planCommand(root, str(args, 'command') || str(args, 'cmd'), str(args, 'cwd'))
      }
    } else {
      outcome = { type: 'result', text: `Unknown tool: ${name}` }
    }
    console.log(`[file-tools] ${name} ${outcome.type}`)
    return outcome
  } catch (error) {
    const message = error instanceof ToolError || error instanceof Error ? error.message : String(error)
    console.log(`[file-tools] ${name} error`)
    return { type: 'result', text: `Error: ${message}` }
  }
}

export const OPENAI_TOOLS = [
  {
    type: 'function' as const,
    function: {
      name: 'list_files',
      description:
        'List one folder. path may be relative to the open workspace, or a full path the user named.',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string', description: 'Folder path. Default .' } }
      }
    }
  },
  {
    type: 'function' as const,
    function: {
      name: 'read_file',
      description: 'Read a text file in the open workspace, or a full path the user named.',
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
      name: 'write_file',
      description:
        'Propose writing a text file. Does not save until the user approves in the chat prompt.',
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
      name: 'create_folder',
      description:
        'Propose creating one folder. Does not create until the user approves. Desktop means the signed-in user Desktop, not C:\\Users\\Public\\Desktop.',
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
      name: 'delete_path',
      description:
        'Propose deleting a file or folder. Does not delete until the user approves. Never delete silently.',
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
      name: 'run_terminal',
      description:
        'Propose one terminal command. It does not run until the user taps Approve. Show the exact command. After approval the command may act on the whole system. Never elevate, bypass UAC, or hide extra commands.',
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string', description: 'Exact command that will run after Approve' },
          cwd: { type: 'string', description: 'Optional working folder. Default is the open workspace.' }
        },
        required: ['command']
      }
    }
  }
]

export const GEMINI_TOOLS = [
  {
    functionDeclarations: OPENAI_TOOLS.map((tool) => ({
      name: tool.function.name,
      description: tool.function.description,
      parameters: tool.function.parameters
    }))
  }
]
