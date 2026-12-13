export type RunLang = 'javascript' | 'typescript' | 'python' | 'unsupported'

export interface RunPlan {
  lang: RunLang
  /** Shell command to execute (already quoted for PowerShell where needed). */
  command: string
  /** Human label for toasts. */
  label: string
  /** Absolute path of the file that will run (may be a scratch file). */
  filePath: string
}

function quotePs(path: string): string {
  // PowerShell-safe single-quoted path (escape embedded single quotes).
  return `'${path.replace(/'/g, "''")}'`
}

function extOf(filePath: string): string {
  const base = filePath.replace(/^.*[/\\]/, '')
  const dot = base.lastIndexOf('.')
  return dot >= 0 ? base.slice(dot).toLowerCase() : ''
}

/** Guess language from raw editor content (used for .md / untitled). */
export function detectLangFromContent(content: string): RunLang | null {
  const text = content.trim()
  if (!text) return null
  if (/^\s*print\s*\(/m.test(text) || /^\s*def\s+\w+/m.test(text) || /^\s*import\s+\w+/m.test(text)) {
    return 'python'
  }
  if (
    /console\.log\s*\(/.test(text) ||
    /(?:const|let|var|function|=>)\s/.test(text) ||
    /^\s*import\s+.+from\s+['"]/m.test(text)
  ) {
    return 'javascript'
  }
  // Trailing semicolons with quotes often mean JS, but print(...) is Python-first above.
  if (/;\s*$/.test(text) && /["']/.test(text)) {
    return 'javascript'
  }
  return null
}

export function langFromPath(filePath: string): RunLang {
  const ext = extOf(filePath)
  if (['.js', '.mjs', '.cjs', '.jsx'].includes(ext)) return 'javascript'
  if (['.ts', '.tsx'].includes(ext)) return 'typescript'
  if (ext === '.py') return 'python'
  return 'unsupported'
}

export function buildRunCommand(filePath: string, lang: RunLang): RunPlan | null {
  const q = quotePs(filePath)
  if (lang === 'javascript') {
    return { lang, command: `node ${q}`, label: 'Node.js', filePath }
  }
  if (lang === 'typescript') {
    // Node 22+ can strip types; keep a clear fallback message in the shell if it fails.
    return {
      lang,
      command: `node --experimental-strip-types ${q}`,
      label: 'TypeScript (Node)',
      filePath
    }
  }
  if (lang === 'python') {
    // Try Windows py launcher first, then python.
    return {
      lang,
      command: `py -3 ${q}; if ($LASTEXITCODE -ne 0) { python ${q} }`,
      label: 'Python',
      filePath
    }
  }
  return null
}

export function scratchNameFor(lang: RunLang): string {
  if (lang === 'python') return 'hello.py'
  if (lang === 'typescript') return 'hello.ts'
  return 'hello.js'
}

/** Normalize markdown / prose that embeds a single statement into runnable source. */
export function extractRunnableSnippet(content: string): string {
  const fenced = content.match(/```(?:python|py|javascript|js|ts|typescript)?\s*([\s\S]*?)```/i)
  if (fenced?.[1]) return fenced[1].trim() + '\n'
  return content.trim() + '\n'
}

/**
 * Adapt a pasted snippet into the target language.
 * Beginner `print("hello")` pastes become `console.log("hello")` for JS/TS.
 */
export function toScratchSource(lang: RunLang, content: string): string {
  const snippet = extractRunnableSnippet(content)
  if (lang === 'javascript' || lang === 'typescript') {
    return snippet.replace(/^\s*print\s*\(/gm, 'console.log(')
  }
  return snippet
}

/** Parse a py/js choice from a prompt answer. */
export function parseScratchChoice(answer: string | null, fallback: RunLang | null): RunLang | null {
  const raw = (answer ?? '').trim().toLowerCase()
  if (!raw) return fallback
  if (raw === 'py' || raw === 'python' || raw === 'hello.py' || raw.endsWith('.py')) return 'python'
  if (
    raw === 'js' ||
    raw === 'javascript' ||
    raw === 'node' ||
    raw === 'hello.js' ||
    raw.endsWith('.js')
  ) {
    return 'javascript'
  }
  if (raw === 'ts' || raw === 'typescript' || raw === 'hello.ts' || raw.endsWith('.ts')) {
    return 'typescript'
  }
  return fallback
}
