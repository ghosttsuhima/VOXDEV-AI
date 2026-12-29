const FENCE = /```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)/g

const CODE_START =
  /^(?:import|export|from|const|let|var|function|class|def|return|if|else|elif|for|while|switch|case|try|catch|finally|public|private|protected|package|using|#include|<!DOCTYPE|<\/?[A-Za-z][\w:-]*)\b/i

/** True when a line is source code, not a spoken note. */
function looksLikeCode(line: string): boolean {
  const text = line.trim()
  if (!text) return false
  if (/^https?:\/\/\S+$/i.test(text)) return true
  if (CODE_START.test(text)) return true
  if (/^[{}();]+$/.test(text)) return true
  if (/^[A-Za-z_][\w.]*\s*\(.*\)\s*;?$/.test(text)) return true
  if (/^[A-Za-z_][\w.]*\s*=/.test(text)) return true
  if (/[{};]$/.test(text) && /[=(){}[\];]/.test(text)) return true
  const words = text.split(/\s+/).length
  const punct = (text.match(/[{}()[\];=<>]/g) || []).length
  return words <= 8 && punct >= 3 && /[A-Za-z_]/.test(text)
}

function keepInline(inner: string): string {
  const text = inner.trim()
  if (!text || looksLikeCode(text)) return ' '
  return text
}

function speakableUnits(text: string): string {
  return text
    .replace(/°\s*C\b/gi, ' degree Celsius')
    .replace(/°\s*F\b/gi, ' degree Fahrenheit')
    .replace(/°/g, ' degree')
    .replace(/\bAQI\.in\b/gi, 'AQI in')
}

/** Chat reply text that voice may read. Code stays on screen and is not spoken. */
export function speechTextFromReply(raw: string): string {
  let text = String(raw ?? '').replace(/\r\n/g, '\n')
  if (!text.trim()) return ''

  text = text.replace(FENCE, '\n')
  text = text.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
  text = text
    .split('\n')
    .filter((line) => {
      const trimmed = line.trim()
      if (!trimmed) return true
      if (/^(?: {4}|\t)/.test(line) && looksLikeCode(trimmed)) return false
      return !looksLikeCode(trimmed)
    })
    .join('\n')

  text = text.replace(/`([^`\n]+)`/g, (_, inner: string) => keepInline(inner))
  text = text.replace(/^#{1,6}\s+/gm, '')
  text = text.replace(/\*\*([^*]+)\*\*/g, '$1')
  text = text.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1$2')
  text = text.replace(/^\s*[-*]\s+/gm, '')
  text = text.replace(/^\s*\d+\.\s+/gm, '')
  text = speakableUnits(text)
  text = text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/[ \t]{2,}/g, ' ').replace(/\s+([.,!?])/g, '$1')
  text = text.trim()

  if (!/[A-Za-z\u0900-\u097F]{2,}/.test(text)) return ''
  return text
}

/** Split a long spoken reply so every sentence can be read, not just the start. */
export function splitSpeechChunks(text: string, max = 1400): string[] {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim()
  if (!clean) return []
  if (clean.length <= max) return [clean]

  const chunks: string[] = []
  let rest = clean
  while (rest.length > max) {
    let cut = rest.lastIndexOf('. ', max)
    if (cut < Math.floor(max * 0.4)) cut = rest.lastIndexOf('? ', max)
    if (cut < Math.floor(max * 0.4)) cut = rest.lastIndexOf('! ', max)
    if (cut < Math.floor(max * 0.4)) cut = rest.lastIndexOf(' ', max)
    if (cut < 1) cut = max
    const piece = rest.slice(0, cut + 1).trim()
    if (piece) chunks.push(piece)
    rest = rest.slice(cut + 1).trim()
  }
  if (rest) chunks.push(rest)
  return chunks
}
