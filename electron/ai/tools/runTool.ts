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

function str(args: ToolArgs, key: string): string {
  const value = args[key]
  return typeof value === 'string' ? value : ''
}

export async function runTool(root: string, name: string, args: ToolArgs): Promise<ToolOutcome> {
  try {
    if (name === 'list_files') return { type: 'result', text: await listFiles(root, str(args, 'path') || '.') }
    if (name === 'read_file') return { type: 'result', text: await readTextFile(root, str(args, 'path')) }
    if (name === 'write_file') {
      return { type: 'approval', plan: await planWrite(root, str(args, 'path'), str(args, 'content')) }
    }
    if (name === 'create_folder') {
      return { type: 'approval', plan: await planMkdir(root, str(args, 'path')) }
    }
    if (name === 'delete_path' || name === 'delete') {
      return { type: 'approval', plan: await planDelete(root, str(args, 'path')) }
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
      description: 'Propose creating one folder. Does not create until the user approves.',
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
