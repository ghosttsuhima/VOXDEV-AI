import { createServer, type Server } from 'http'
import { existsSync, readFileSync, statSync } from 'fs'
import { readFile } from 'fs/promises'
import { homedir } from 'os'
import { extname, join, normalize, resolve, sep } from 'path'
import { runCommand } from './runCommand'
import type { ProjectDownload } from './projectCreate'

export type ProjectPreview = {
  url: string
  folderName: string
  folderPath: string
}

type LastProject = {
  folder: string
  folderName: string
  download?: ProjectDownload
  code?: string
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.map': 'application/json; charset=utf-8'
}

const servers = new Map<string, { server: Server; url: string }>()
let lastProject: LastProject | null = null

export function rememberProject(project: LastProject): void {
  lastProject = project
}

export function lastCreatedProject(): LastProject | null {
  return lastProject
}

function insideRoot(root: string, target: string): boolean {
  const base = resolve(root)
  const full = resolve(target)
  return full === base || full.startsWith(base + sep)
}

function isViteSourceIndex(folder: string): boolean {
  const index = join(folder, 'index.html')
  if (!existsSync(index)) return false
  const html = readFileSync(index, 'utf8')
  return /src=["']\/src\//.test(html) || /type=["']module["']/.test(html)
}

export async function previewRootFor(folder: string): Promise<string | null> {
  const dist = join(folder, 'dist')
  const exported = join(folder, 'out')
  if (existsSync(join(dist, 'index.html'))) return dist
  if (existsSync(join(exported, 'index.html'))) return exported
  if (existsSync(join(folder, 'index.html')) && !isViteSourceIndex(folder)) return folder
  if (existsSync(join(folder, 'package.json'))) {
    try {
      await runCommand(folder, 'npm run build')
    } catch {
      /* preview can still fall back to a static index */
    }
    if (existsSync(join(dist, 'index.html'))) return dist
    if (existsSync(join(exported, 'index.html'))) return exported
  }
  if (existsSync(join(folder, 'index.html'))) return folder
  return null
}

function safeFile(root: string, urlPath: string): string | null {
  const decoded = decodeURIComponent((urlPath.split('?')[0] || '/').replace(/\\/g, '/'))
  const relative = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '')
  const target = normalize(join(root, relative))
  if (!insideRoot(root, target)) return null
  if (existsSync(target) && statSync(target).isFile()) return target
  if (!extname(target) && existsSync(join(root, 'index.html'))) return join(root, 'index.html')
  return null
}

export function isAllowedPreviewFolder(folderPath: string): boolean {
  if (!folderPath || !existsSync(folderPath) || !statSync(folderPath).isDirectory()) return false
  const resolved = resolve(folderPath).toLowerCase()
  const home = homedir().toLowerCase()
  return resolved.startsWith(home)
}

export async function startProjectPreview(folder: string, folderName: string): Promise<ProjectPreview | undefined> {
  if (!isAllowedPreviewFolder(folder)) return undefined
  const root = await previewRootFor(folder)
  if (!root) return undefined
  const existing = servers.get(root)
  if (existing) return { url: existing.url, folderName, folderPath: folder }

  const server = createServer((req, res) => {
    const file = safeFile(root, req.url || '/')
    if (!file) {
      res.writeHead(404)
      res.end('Not found')
      return
    }
    void readFile(file)
      .then((body) => {
        res.writeHead(200, { 'content-type': MIME[extname(file).toLowerCase()] || 'application/octet-stream' })
        res.end(body)
      })
      .catch(() => {
        res.writeHead(500)
        res.end('Preview failed')
      })
  })

  const url = await new Promise<string>((resolveUrl, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      if (!address || typeof address === 'string') {
        reject(new Error('Preview start nahi hua.'))
        return
      }
      resolveUrl(`http://127.0.0.1:${address.port}/`)
    })
  })

  servers.set(root, { server, url })
  return { url, folderName, folderPath: folder }
}

export function stopProjectPreviews(): void {
  for (const entry of servers.values()) entry.server.close()
  servers.clear()
}
