const TASK =
  /\b(file|files|folder|folders|code|codebase|function|bug|error|create|banao|bana|bnana|delete|hatao|remove|read|padho|padh|write|likho|search|project|path|desktop|documents|downloads|fix|implement|refactor|component|api|class|import|src|electron)\b/i

const CODING =
  /\b(npm|npx|yarn|pnpm|pip|pip3|python|node|git|react|vite|next|vue|angular|svelte|html|css|javascript|typescript|java|xml|json|todo|website|webpage|script|server|terminal|cmd|command|install|build|compile|debug|lint|test|run|start|dev|app|scaffold|karo|krdo|kardo|chalao|chala|dikhao|dikha)\b/i

const PATH = /[A-Za-z]:[\\/]|[\w./\\-]+\.(?:ts|tsx|js|jsx|mjs|py|java|json|md|css|html|txt|xml)\b/i

const DISK_WORK =
  /\b(file|files|folder|folders|desktop|documents|downloads|save|saved|project|npm|npx|install|mkdir|scaffold|delete|hatao|path)\b/i

const CREATE_ON_DISK =
  /\b(banao|bana do|banado|create|make|bana)\b[\s\S]{0,40}\b(app|project|website|webpage|folder|file)\b|\b(app|project|website|webpage|folder|file)\b[\s\S]{0,40}\b(banao|bana do|banado|create|make|bana)\b/i

const ASK_CODE =
  /\b(code|program|script|function|snippet|python|javascript|typescript|java|html|css|react|golang|rust|php|ruby|kotlin|swift)\b/i

const FOLDER_WORD = /\b(folder|folders|directory|directories|mkdir)\b/i

const CREATE_VERB =
  /\b(create|make|mkdir|banao|bana do|banado|bana|banane|banaye|banaiye|banana|banae|bnana|bnao|bna)\b/i

/** Voice or text request that should be completed with tools. */
export function isCodingTask(question: string): boolean {
  const text = question.trim()
  if (!text) return false
  return PATH.test(text) || TASK.test(text) || CODING.test(text)
}

/** User asked for code in chat. Do not ask for a folder or write files. */
export function isChatCodeRequest(question: string): boolean {
  const text = question.trim()
  if (!text) return false
  if (PATH.test(text) || DISK_WORK.test(text) || CREATE_ON_DISK.test(text)) return false
  return ASK_CODE.test(text)
}

/** User asked to create a folder. This is the only request that may ask for a path. */
export function isFolderCreateRequest(question: string): boolean {
  const text = question.trim()
  if (!text) return false
  if (/\bmkdir\b/i.test(text)) return true
  return FOLDER_WORD.test(text) && CREATE_VERB.test(text)
}

const SHOW_VERB = /\b(dikhao|dikha|dekhao|dekha|show|preview|dikhana|dekhana|dikhaiye)\b/i
const PROJECT_WORD = /\b(project|app|website|webpage|site|demo)\b/i

const DEMO_WORD = /\b(demo|design|complete|ready)\b/i
const SITE_KIND =
  /\b(website|webpage|site|demo|coffee|cafe|restaurant|shop|store|portfolio|hotel|gym|clinic|salon|car|showroom)\b/i

/** User asked to create a React app or any other project. */
export function isProjectCreateRequest(question: string): boolean {
  const text = question.trim()
  if (!text) return false
  if (isFolderCreateRequest(text) && !PROJECT_WORD.test(text) && !SITE_KIND.test(text)) return false
  if (CREATE_VERB.test(text) && (PROJECT_WORD.test(text) || SITE_KIND.test(text))) return true
  if (SITE_KIND.test(text) && (DEMO_WORD.test(text) || SHOW_VERB.test(text))) return true
  return false
}

/** User asked to show a project in chat. */
export function isProjectShowRequest(question: string): boolean {
  const text = question.trim()
  if (!text) return false
  if (isProjectCreateRequest(text)) return false
  return SHOW_VERB.test(text) && PROJECT_WORD.test(text)
}

/** Reply is asking the user for a path, folder name, or save location. */
export function asksForPath(text: string): boolean {
  const value = text.trim()
  if (!value) return false
  if (/\b(where you'd like|where you would like|where to create|where should i)\b/i.test(value)) {
    return true
  }
  return (
    /\b(path|folder|folders|directory|location|kahan|kahaan)\b/i.test(value) &&
    /\b(batao|bataiye|chahiye|chahenge|let me know|please|which|kis|kaunsa|confirm)\b/i.test(value)
  )
}

/** Drop sentences that ask for a path, folder name, or save location. */
export function dropPathAsks(text: string): string {
  return text
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence && !asksForPath(sentence))
    .join(' ')
    .trim()
}

/** A normal remark. No file, folder, or code task. */
export function isPlainTalk(question: string): boolean {
  const text = question.trim()
  if (!text || text.length > 400) return false
  if (isCodingTask(text)) return false
  return true
}
