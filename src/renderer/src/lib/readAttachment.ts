export interface AttachmentText {
  name: string
  text: string
  size: number
  kind: string
}

const TEXT_EXT = new Set([
  'txt',
  'md',
  'json',
  'csv',
  'tsv',
  'xml',
  'html',
  'htm',
  'css',
  'scss',
  'js',
  'jsx',
  'ts',
  'tsx',
  'mjs',
  'cjs',
  'py',
  'java',
  'c',
  'h',
  'cpp',
  'cs',
  'go',
  'rs',
  'rb',
  'php',
  'sql',
  'yml',
  'yaml',
  'toml',
  'ini',
  'env',
  'log',
  'svg',
  'pom',
  'gradle'
])

const SKIP_DIR = new Set(['node_modules', '.git', 'dist', 'out', 'build', '.voxdev'])
const PER_FILE = 24000
const FOLDER_FILES = 40
const FOLDER_CHARS = 80000

const extOf = (name: string): string => {
  const base = name.split(/[/\\]/).pop() ?? name
  const dot = base.lastIndexOf('.')
  return dot >= 0 ? base.slice(dot + 1).toLowerCase() : ''
}

const decodeXml = (value: string): string =>
  value
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")

const clip = (text: string, limit = PER_FILE): string => {
  const clean = text.replace(/\u0000/g, '').trim()
  if (clean.length <= limit) return clean
  return `${clean.slice(0, limit)}\n\n[truncated]`
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const copy = new Uint8Array(data.byteLength)
  copy.set(data)
  const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  const buf = await new Response(stream).arrayBuffer()
  return new Uint8Array(buf)
}

async function readZipText(bytes: Uint8Array, entryName: string): Promise<string | null> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let eocd = -1
  const scanFrom = Math.max(0, bytes.length - 22 - 65535)
  for (let i = bytes.length - 22; i >= scanFrom; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) return null
  const count = view.getUint16(eocd + 10, true)
  let cursor = view.getUint32(eocd + 16, true)
  for (let n = 0; n < count; n += 1) {
    if (view.getUint32(cursor, true) !== 0x02014b50) break
    const method = view.getUint16(cursor + 10, true)
    const compSize = view.getUint32(cursor + 20, true)
    const nameLen = view.getUint16(cursor + 28, true)
    const extraLen = view.getUint16(cursor + 30, true)
    const commentLen = view.getUint16(cursor + 32, true)
    const localOff = view.getUint32(cursor + 42, true)
    const name = new TextDecoder().decode(bytes.subarray(cursor + 46, cursor + 46 + nameLen))
    cursor += 46 + nameLen + extraLen + commentLen
    if (name !== entryName) continue
    const localNameLen = view.getUint16(localOff + 26, true)
    const localExtraLen = view.getUint16(localOff + 28, true)
    const dataOff = localOff + 30 + localNameLen + localExtraLen
    const compressed = bytes.subarray(dataOff, dataOff + compSize)
    const raw = method === 0 ? compressed : method === 8 ? await inflateRaw(compressed) : null
    return raw ? new TextDecoder().decode(raw) : null
  }
  return null
}

async function listZipNames(bytes: Uint8Array): Promise<string[]> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let eocd = -1
  const scanFrom = Math.max(0, bytes.length - 22 - 65535)
  for (let i = bytes.length - 22; i >= scanFrom; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) return []
  const count = view.getUint16(eocd + 10, true)
  let cursor = view.getUint32(eocd + 16, true)
  const names: string[] = []
  for (let n = 0; n < count; n += 1) {
    if (view.getUint32(cursor, true) !== 0x02014b50) break
    const nameLen = view.getUint16(cursor + 28, true)
    const extraLen = view.getUint16(cursor + 30, true)
    const commentLen = view.getUint16(cursor + 32, true)
    names.push(new TextDecoder().decode(bytes.subarray(cursor + 46, cursor + 46 + nameLen)))
    cursor += 46 + nameLen + extraLen + commentLen
  }
  return names
}

function textsFromXml(xml: string, pattern: RegExp): string {
  const parts: string[] = []
  for (const match of xml.matchAll(pattern)) {
    const value = decodeXml(match[1] ?? '').trim()
    if (value) parts.push(value)
  }
  return parts.join('\n')
}

async function readDocx(bytes: Uint8Array): Promise<string> {
  const xml = await readZipText(bytes, 'word/document.xml')
  if (!xml) return 'This .docx did not contain readable document text.'
  const paragraphs = xml.split(/<w:p[\s>]/).map((part) =>
    textsFromXml(part, /<w:t[^>]*>([\s\S]*?)<\/w:t>/g).replace(/\n/g, '')
  )
  const text = paragraphs.filter(Boolean).join('\n')
  return text || 'This .docx had no text paragraphs.'
}

async function readPptx(bytes: Uint8Array): Promise<string> {
  const names = (await listZipNames(bytes))
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .sort()
  const slides: string[] = []
  for (const name of names) {
    const xml = await readZipText(bytes, name)
    if (!xml) continue
    const text = textsFromXml(xml, /<a:t[^>]*>([\s\S]*?)<\/a:t>/g)
    if (text) slides.push(text)
  }
  return slides.join('\n\n') || 'This .pptx had no readable slide text.'
}

async function readXlsx(bytes: Uint8Array): Promise<string> {
  const shared = await readZipText(bytes, 'xl/sharedStrings.xml')
  const strings = shared ? textsFromXml(shared, /<t[^>]*>([\s\S]*?)<\/t>/g) : ''
  return strings || 'This .xlsx had no readable cell text.'
}

function pdfStrings(content: string): string {
  const parts: string[] = []
  const tj = /\((?:\\.|[^\\)])*\)\s*Tj/g
  for (const match of content.matchAll(tj)) {
    parts.push(unescapePdf(match[0].slice(1, match[0].lastIndexOf(')'))))
  }
  const array = /\[((?:\s*\((?:\\.|[^\\)])*\)\s*)+)\]\s*TJ/g
  for (const match of content.matchAll(array)) {
    const bits = [...match[1].matchAll(/\((?:\\.|[^\\)])*\)/g)].map((item) =>
      unescapePdf(item[0].slice(1, -1))
    )
    parts.push(bits.join(''))
  }
  return parts.join('\n')
}

function unescapePdf(value: string): string {
  return value
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\n')
    .replace(/\\t/g, '\t')
    .replace(/\\\(/g, '(')
    .replace(/\\\)/g, ')')
    .replace(/\\\\/g, '\\')
}

async function readPdf(bytes: Uint8Array): Promise<string> {
  const source = new TextDecoder('latin1').decode(bytes)
  const chunks: string[] = []
  const streams = source.matchAll(/stream\r?\n([\s\S]*?)endstream/g)
  for (const match of streams) {
    const headerStart = Math.max(0, match.index - 300)
    const header = source.slice(headerStart, match.index)
    const raw = match[1]
    let text = ''
    if (header.includes('/FlateDecode')) {
      try {
        const inflated = await inflateRaw(Uint8Array.from(raw, (char) => char.charCodeAt(0)))
        text = new TextDecoder('latin1').decode(inflated)
      } catch {
        text = ''
      }
    } else {
      text = raw
    }
    const pulled = pdfStrings(text)
    if (pulled.trim()) chunks.push(pulled.trim())
  }
  return chunks.join('\n') || 'This PDF had no extractable text. A scanned PDF needs the words copied out.'
}

const describe = (file: File, name: string, text: string): AttachmentText => ({
  name,
  text,
  size: file.size,
  kind: (extOf(name) || 'file').toUpperCase()
})

export async function readAttachmentFile(file: File, name = file.name): Promise<AttachmentText> {
  const kind = extOf(name)
  try {
    if (kind === 'docx') return describe(file, name, clip(await readDocx(new Uint8Array(await file.arrayBuffer()))))
    if (kind === 'pptx') return describe(file, name, clip(await readPptx(new Uint8Array(await file.arrayBuffer()))))
    if (kind === 'xlsx') return describe(file, name, clip(await readXlsx(new Uint8Array(await file.arrayBuffer()))))
    if (kind === 'pdf') return describe(file, name, clip(await readPdf(new Uint8Array(await file.arrayBuffer()))))
    if (kind === 'doc') {
      return describe(file, name, 'Legacy .doc cannot be read. Save the file as .docx and attach that.')
    }
    if (TEXT_EXT.has(kind) || kind === '') {
      return describe(file, name, clip(await file.text()))
    }
    const sniffed = await file.slice(0, 8000).text()
    if (sniffed.includes('\u0000')) {
      return describe(file, name, `“${name}” is a binary file, so its contents were not inlined.`)
    }
    return describe(file, name, clip(await file.text()))
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'could not be read'
    return describe(file, name, `Could not read ${name}: ${reason}`)
  }
}

export async function readAttachmentList(files: File[]): Promise<AttachmentText[]> {
  const picked = files.filter((file) => {
    const rel = file.webkitRelativePath || file.name
    return !rel.split(/[/\\]/).some((part) => SKIP_DIR.has(part))
  })
  const limited = picked.slice(0, FOLDER_FILES)
  const out: AttachmentText[] = []
  let used = 0
  for (const file of limited) {
    if (used >= FOLDER_CHARS) break
    const name = file.webkitRelativePath || file.name
    const item = await readAttachmentFile(file, name)
    const room = FOLDER_CHARS - used
    const text = item.text.length > room ? `${item.text.slice(0, room)}\n\n[truncated]` : item.text
    used += text.length
    out.push({ name, text, size: item.size, kind: item.kind })
  }
  if (picked.length > limited.length) {
    out.push({
      name: 'folder',
      text: `${picked.length - limited.length} more files were skipped. Attach a smaller folder or a single file.`,
      size: 0,
      kind: 'DIR'
    })
  }
  return out
}
