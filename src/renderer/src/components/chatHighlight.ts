import hljs from 'highlight.js/lib/core'
import java from 'highlight.js/lib/languages/java'
import javascript from 'highlight.js/lib/languages/javascript'
import typescript from 'highlight.js/lib/languages/typescript'
import python from 'highlight.js/lib/languages/python'
import xml from 'highlight.js/lib/languages/xml'
import css from 'highlight.js/lib/languages/css'
import json from 'highlight.js/lib/languages/json'
import bash from 'highlight.js/lib/languages/bash'
import sql from 'highlight.js/lib/languages/sql'
import csharp from 'highlight.js/lib/languages/csharp'
import cpp from 'highlight.js/lib/languages/cpp'
import go from 'highlight.js/lib/languages/go'
import rust from 'highlight.js/lib/languages/rust'
import kotlin from 'highlight.js/lib/languages/kotlin'
import plaintext from 'highlight.js/lib/languages/plaintext'

let registered = false

function ensureRegistered(): void {
  if (registered) return
  hljs.registerLanguage('java', java)
  hljs.registerLanguage('javascript', javascript)
  hljs.registerLanguage('js', javascript)
  hljs.registerLanguage('jsx', javascript)
  hljs.registerLanguage('typescript', typescript)
  hljs.registerLanguage('ts', typescript)
  hljs.registerLanguage('tsx', typescript)
  hljs.registerLanguage('python', python)
  hljs.registerLanguage('py', python)
  hljs.registerLanguage('xml', xml)
  hljs.registerLanguage('html', xml)
  hljs.registerLanguage('css', css)
  hljs.registerLanguage('json', json)
  hljs.registerLanguage('bash', bash)
  hljs.registerLanguage('shell', bash)
  hljs.registerLanguage('sh', bash)
  hljs.registerLanguage('sql', sql)
  hljs.registerLanguage('csharp', csharp)
  hljs.registerLanguage('cs', csharp)
  hljs.registerLanguage('cpp', cpp)
  hljs.registerLanguage('c', cpp)
  hljs.registerLanguage('go', go)
  hljs.registerLanguage('rust', rust)
  hljs.registerLanguage('kotlin', kotlin)
  hljs.registerLanguage('kt', kotlin)
  hljs.registerLanguage('plaintext', plaintext)
  hljs.registerLanguage('text', plaintext)
  registered = true
}

const ALIASES: Record<string, string> = {
  js: 'javascript',
  jsx: 'javascript',
  ts: 'typescript',
  tsx: 'typescript',
  py: 'python',
  sh: 'bash',
  shell: 'bash',
  html: 'xml',
  cs: 'csharp',
  c: 'cpp',
  kt: 'kotlin',
  text: 'plaintext'
}

/** Highlight fenced code for chat; returns escaped HTML span tokens. */
export function highlightChatCode(code: string, langHint?: string): { html: string; language: string } {
  ensureRegistered()
  const raw = String(code ?? '')
  const hint = String(langHint || '')
    .trim()
    .toLowerCase()
    .replace(/^\./, '')
    .split(/[\s,{]/)[0] || ''
  const mapped = ALIASES[hint] || hint

  try {
    if (mapped && hljs.getLanguage(mapped)) {
      const result = hljs.highlight(raw, { language: mapped, ignoreIllegals: true })
      return { html: result.value, language: result.language || mapped }
    }
    const auto = hljs.highlightAuto(raw, [
      'java',
      'javascript',
      'typescript',
      'python',
      'xml',
      'css',
      'json',
      'bash',
      'sql',
      'csharp',
      'cpp',
      'go',
      'rust',
      'kotlin'
    ])
    if (auto.relevance > 3) {
      return { html: auto.value, language: auto.language || 'auto' }
    }
  } catch {
    /* fall through */
  }

  const plain = hljs.highlight(raw, { language: 'plaintext', ignoreIllegals: true })
  return { html: plain.value, language: 'plaintext' }
}
