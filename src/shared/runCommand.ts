export type RunLang = 'javascript' | 'typescript' | 'python' | 'java' | 'xml' | 'unsupported'

export interface RunPlan {
  lang: RunLang
  /** Shell command to execute (already quoted for PowerShell where needed). */
  command: string
  /** Human label for toasts. */
  label: string
  /** Absolute path of the file that will run (may be a scratch file). */
  filePath: string
  /** execute = run program; validate = check data format; guide = install help only */
  mode: 'execute' | 'validate' | 'guide'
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

function parentDir(filePath: string): string {
  const normalized = filePath.replace(/[/\\]+$/, '')
  const idx = Math.max(normalized.lastIndexOf('\\'), normalized.lastIndexOf('/'))
  return idx >= 0 ? normalized.slice(0, idx) : normalized
}

function fileStem(filePath: string): string {
  const base = filePath.replace(/^.*[/\\]/, '')
  const dot = base.lastIndexOf('.')
  return dot >= 0 ? base.slice(0, dot) : base
}

/** Guess language from raw editor content (used for .md / untitled). */
export function detectLangFromContent(content: string): RunLang | null {
  const text = content.trim()
  if (!text) return null
  if (
    /^\s*public\s+class\s+\w+/m.test(text) ||
    (/^\s*class\s+\w+/m.test(text) && /System\.out\.println/.test(text))
  ) {
    return 'java'
  }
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
  if (ext === '.java') return 'java'
  if (['.xml', '.pom', '.xsl', '.xsd'].includes(ext)) return 'xml'
  return 'unsupported'
}

/** Clear reason when a path/extension cannot be executed as a program. */
export function unsupportedRunMessage(filePathOrName: string): string {
  const ext = extOf(filePathOrName) || '(no extension)'
  const name = filePathOrName.replace(/^.*[/\\]/, '') || filePathOrName
  if (['.html', '.htm', '.css', '.json', '.yml', '.yaml', '.md', '.markdown', '.txt', '.svg'].includes(ext)) {
    return `${name} (${ext}) is not an executable program. Open a .js / .ts / .py / .java file — or use Run on .xml to validate markup.`
  }
  return `No runner for ${name} (${ext}). Supported: Node (.js), TypeScript (.ts), Python (.py), Java (.java). XML (.xml/.pom) validates only.`
}

/** PowerShell: detect JDK and optionally print winget install guidance. */
function javaJdkPreamble(): string {
  return [
    `$javac = Get-Command javac -ErrorAction SilentlyContinue`,
    `$java = Get-Command java -ErrorAction SilentlyContinue`,
    `if (-not $javac -or -not $java) {`,
    `  Write-Host ''`,
    `  Write-Host 'JDK not found (need javac + java on PATH).' -ForegroundColor Yellow`,
    `  Write-Host 'VOXDEV can guide install:' -ForegroundColor Cyan`,
    `  Write-Host '  1) winget install Microsoft.OpenJDK.21 --accept-package-agreements' -ForegroundColor White`,
    `  Write-Host '  2) Or download Temurin/OpenJDK, then reopen VOXDEV so PATH updates.' -ForegroundColor White`,
    `  Write-Host '  3) Verify: javac -version' -ForegroundColor White`,
    `  if (Get-Command winget -ErrorAction SilentlyContinue) {`,
    `    Write-Host ''`,
    `    Write-Host 'winget is available. Run the install command above in this terminal, then Run again.' -ForegroundColor Green`,
    `  } else {`,
    `    Write-Host 'winget not found — install JDK manually from https://adoptium.net/' -ForegroundColor Yellow`,
    `  }`,
    `  exit 1`,
    `}`,
    `Write-Host (\"JDK: \" + (& javac -version 2>&1 | Out-String).Trim()) -ForegroundColor DarkGray`
  ].join('; ')
}

export function buildRunCommand(filePath: string, lang: RunLang): RunPlan | null {
  const q = quotePs(filePath)
  const name = filePath.replace(/^.*[/\\]/, '') || filePath

  if (lang === 'javascript') {
    return {
      lang,
      mode: 'execute',
      command: `Write-Host '→ Node.js' -ForegroundColor Cyan; node ${q}`,
      label: 'Node.js',
      filePath
    }
  }
  if (lang === 'typescript') {
    return {
      lang,
      mode: 'execute',
      command: [
        `Write-Host '→ TypeScript (Node)' -ForegroundColor Cyan`,
        `node --experimental-strip-types ${q}`,
        `if ($LASTEXITCODE -ne 0) { Write-Host 'TypeScript run failed. Need Node 22+ (node --experimental-strip-types) or install tsx: npm i -g tsx' -ForegroundColor Yellow }`
      ].join('; '),
      label: 'TypeScript (Node)',
      filePath
    }
  }
  if (lang === 'python') {
    return {
      lang,
      mode: 'execute',
      command: [
        `Write-Host '→ Python' -ForegroundColor Cyan;`,
        `if (Get-Command py -ErrorAction SilentlyContinue) { py -3 ${q} }`,
        `elseif (Get-Command python -ErrorAction SilentlyContinue) { python ${q} }`,
        `elseif (Get-Command python3 -ErrorAction SilentlyContinue) { python3 ${q} }`,
        `else { Write-Host 'Python not found on PATH. Install Python 3 and ensure py/python works in a terminal.' -ForegroundColor Yellow }`
      ].join(' '),
      label: 'Python',
      filePath
    }
  }
  if (lang === 'java') {
    const dir = quotePs(parentDir(filePath))
    const cls = fileStem(filePath)
    return {
      lang,
      mode: 'execute',
      command: [
        `Write-Host '→ Java (javac + java)' -ForegroundColor Cyan`,
        javaJdkPreamble(),
        `javac ${q}`,
        `if ($LASTEXITCODE -ne 0) { Write-Host 'javac failed.' -ForegroundColor Yellow; exit $LASTEXITCODE }`,
        `java -cp ${dir} ${cls}`
      ].join('; '),
      label: 'Java',
      filePath
    }
  }
  if (lang === 'xml') {
    // Validate well-formedness — never pretend XML is an executable program.
    // Join with '; ' so PowerShell runs each statement (space-join breaks Write-Host chains).
    return {
      lang,
      mode: 'validate',
      command: [
        `Write-Host '→ XML validate (not executing)' -ForegroundColor Cyan`,
        `Write-Host \"${name} is markup/data - VOXDEV checks well-formed XML instead of running it.\" -ForegroundColor DarkGray`,
        `try { $raw = Get-Content -LiteralPath ${q} -Raw -ErrorAction Stop; if ([string]::IsNullOrWhiteSpace($raw)) { throw 'File is empty' }; $xml = New-Object System.Xml.XmlDocument; $xml.XmlResolver = $null; $xml.LoadXml($raw); $root = $xml.DocumentElement.Name; Write-Host (\"Well-formed XML (root <\" + $root + \">)\") -ForegroundColor Green } catch { Write-Host 'Invalid / not well-formed XML' -ForegroundColor Red; Write-Host $_.Exception.Message -ForegroundColor Yellow; exit 1 }`
      ].join('; '),
      label: 'XML validate',
      filePath
    }
  }
  return null
}

export function scratchNameFor(lang: RunLang): string {
  if (lang === 'python') return 'hello.py'
  if (lang === 'typescript') return 'hello.ts'
  if (lang === 'java') return 'Hello.java'
  if (lang === 'xml') return 'sample.xml'
  return 'hello.js'
}

/** Normalize markdown / prose that embeds a single statement into runnable source. */
export function extractRunnableSnippet(content: string): string {
  const fenced = content.match(/```(?:python|py|javascript|js|ts|typescript|java|xml)?\s*([\s\S]*?)```/i)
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
  if (lang === 'java' && !/class\s+\w+/.test(snippet)) {
    return `public class Hello {\n    public static void main(String[] args) {\n        System.out.println(${JSON.stringify(snippet.trim())});\n    }\n}\n`
  }
  return snippet
}

/** Parse a py/js/java choice from a prompt answer. */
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
  if (raw === 'java' || raw === 'hello.java' || raw.endsWith('.java')) return 'java'
  return fallback
}
