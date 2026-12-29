import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'fs'
import { homedir } from 'os'
import { dirname, join, relative, resolve } from 'path'
import { spawn } from 'child_process'
import { askAI, type AiProvider } from '../askAI'
import { runCommand } from './runCommand'
import { isSecretFileName } from '../edits'
import { rememberProject, startProjectPreview, type ProjectPreview } from './projectPreview'
import {
  completeSiteFiles,
  isWebsiteDemoRequest,
  siteStackFromQuestion
} from './siteDemo'

export type ProjectDownload = {
  folderName: string
  folderPath: string
  zipPath: string
}

export function downloadsFolder(): string {
  const home = homedir()
  const dirs = [join(home, 'Downloads'), join(home, 'OneDrive', 'Downloads'), join(home, 'Desktop')]
  return dirs.find((dir) => existsSync(dir)) || home
}

function slugName(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
  return cleaned || 'project'
}

export function projectNameFromQuestion(question: string): string {
  const named = [
    /\bnaam\s+["']?([A-Za-z][A-Za-z0-9_-]{0,40})["']?/i,
    /\bnamed\s+["']?([A-Za-z][A-Za-z0-9_-]{0,40})["']?/i,
    /\bname\s+["']?([A-Za-z][A-Za-z0-9_-]{0,40})["']?/i,
    /["']([A-Za-z][A-Za-z0-9_-]{0,40})["']/
  ]
  for (const pattern of named) {
    const value = question.match(pattern)?.[1]
    if (value && !/^(project|app|react|website|folder)$/i.test(value)) return slugName(value)
  }
  const before = question.match(/\b([A-Za-z][A-Za-z0-9_-]{1,40})\s+(?:project|app|website|webpage)\b/i)?.[1]
  if (before && !/^(ek|a|the|naya|new|mera|my|koi|kisi|react|vue|next)$/i.test(before)) {
    return slugName(before)
  }
  if (/\b(car|showroom)\b/i.test(question)) return 'car-showroom'
  if (/\b(coffee|cafe|brew)\b/i.test(question)) return 'coffee-shop'
  if (/\b(restaurant|food|dining)\b/i.test(question)) return 'restaurant'
  if (/\b(shop|store)\b/i.test(question)) return 'shop'
  if (/\breact\b/i.test(question)) return 'react-app'
  if (/\bvue\b/i.test(question)) return 'vue-app'
  if (/\bnext\b/i.test(question)) return 'next-app'
  if (/\b(website|webpage|site|demo)\b/i.test(question)) return 'website'
  if (/\btodo\b/i.test(question)) return 'todo-app'
  return 'project'
}

function uniqueFolder(parent: string, name: string): string {
  const first = join(parent, name)
  if (!existsSync(first)) return first
  for (let index = 2; index < 50; index++) {
    const next = join(parent, `${name}-${index}`)
    if (!existsSync(next)) return next
  }
  return join(parent, `${name}-${Date.now()}`)
}

const SKIP_CODE_DIRS = new Set(['node_modules', '.git', 'dist', 'out', '.next', 'coverage'])
const TEXT_CODE_EXT = new Set([
  '.html',
  '.css',
  '.js',
  '.jsx',
  '.ts',
  '.tsx',
  '.vue',
  '.svelte',
  '.json',
  '.md',
  '.py',
  '.php',
  '.txt'
])

function langFromFile(filePath: string): string {
  const ext = filePath.slice(filePath.lastIndexOf('.')).toLowerCase()
  if (ext === '.js' || ext === '.jsx' || ext === '.mjs') return 'javascript'
  if (ext === '.ts' || ext === '.tsx') return 'typescript'
  if (ext === '.html') return 'html'
  if (ext === '.css') return 'css'
  if (ext === '.json') return 'json'
  if (ext === '.py') return 'python'
  if (ext === '.php') return 'php'
  if (ext === '.vue') return 'vue'
  if (ext === '.svelte') return 'svelte'
  if (ext === '.md') return 'markdown'
  return ''
}

/** Collect project source so chat can show the demo code. */
export function readProjectCode(folder: string): string {
  const files: string[] = []
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (SKIP_CODE_DIRS.has(entry.name) || isSecretFileName(entry.name)) continue
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        walk(full)
        continue
      }
      const ext = entry.name.slice(entry.name.lastIndexOf('.')).toLowerCase()
      if (!TEXT_CODE_EXT.has(ext)) continue
      if (statSync(full).size > 80_000) continue
      files.push(full)
    }
  }
  if (!existsSync(folder)) return ''
  walk(folder)
  files.sort()
  return files
    .map((full) => {
      const rel = relative(folder, full).replace(/\\/g, '/')
      const content = readFileSync(full, 'utf8').replace(/\s+$/, '')
      return `${rel}\n\`\`\`${langFromFile(rel)}\n${content}\n\`\`\``
    })
    .join('\n\n')
}

function writeSafe(root: string, rel: string, content: string): void {
  const target = resolve(root, rel)
  const inside = relative(root, target)
  if (!inside || inside.startsWith('..') || inside.includes('..\\')) return
  if (isSecretFileName(rel.split(/[\\/]/).pop() || rel)) return
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, content, 'utf8')
}

function fallbackFiles(question: string, name: string): Array<{ path: string; content: string }> {
  if (/\breact\b/i.test(question)) {
    return [
      {
        path: 'package.json',
        content: JSON.stringify(
          {
            name,
            private: true,
            version: '0.0.0',
            type: 'module',
            scripts: { dev: 'vite', build: 'vite build', preview: 'vite preview' },
            dependencies: { react: '^19.0.0', 'react-dom': '^19.0.0' },
            devDependencies: { vite: '^6.0.0', '@vitejs/plugin-react': '^4.3.4' }
          },
          null,
          2
        )
      },
      {
        path: 'index.html',
        content: `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${name}</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.jsx"></script>
  </body>
</html>
`
      },
      {
        path: 'vite.config.js',
        content: `import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()]
})
`
      },
      {
        path: 'src/main.jsx',
        content: `import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import './index.css'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>
)
`
      },
      {
        path: 'src/App.jsx',
        content: `export default function App() {
  return (
    <main>
      <h1>${name}</h1>
      <p>React project ready.</p>
    </main>
  )
}
`
      },
      {
        path: 'src/index.css',
        content: `body { margin: 0; font-family: sans-serif; }
main { padding: 24px; }
`
      }
    ]
  }
  if (/\bpython\b/i.test(question)) {
    return [
      { path: 'main.py', content: `print("${name} ready")\n` },
      { path: 'requirements.txt', content: '' },
      { path: 'README.md', content: `# ${name}\n\nRun \`python main.py\`.\n` }
    ]
  }
  return [
    {
      path: 'index.html',
      content: `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${name}</title>
    <link rel="stylesheet" href="style.css" />
  </head>
  <body>
    <header>
      <strong>${name}</strong>
      <nav>
        <a href="#home">Home</a>
        <a href="#about">About</a>
        <a href="#contact">Contact</a>
      </nav>
    </header>
    <main>
      <section id="home" class="hero">
        <p class="eyebrow">Demo website</p>
        <h1>${name}</h1>
        <p>Yeh ek ready demo site hai. Files isi folder mein hain.</p>
        <button id="cta" type="button">Get started</button>
      </section>
      <section id="about">
        <h2>About</h2>
        <p>${name} ek simple demo website hai. Isko browser mein kholo aur edit karo.</p>
      </section>
      <section id="contact">
        <h2>Contact</h2>
        <form id="contact-form">
          <input name="name" placeholder="Name" required />
          <input name="email" type="email" placeholder="Email" required />
          <button type="submit">Send</button>
        </form>
        <p id="status"></p>
      </section>
    </main>
    <script src="script.js"></script>
  </body>
</html>
`
    },
    {
      path: 'style.css',
      content: `* { box-sizing: border-box; }
body { margin: 0; font-family: Georgia, serif; color: #1b1b1b; background: #f6f1e8; }
header { display: flex; justify-content: space-between; align-items: center; padding: 20px 32px; background: #1f3b2d; color: #fff; }
nav a { color: #fff; margin-left: 16px; text-decoration: none; }
main { max-width: 880px; margin: 0 auto; padding: 32px 20px 64px; }
.hero { padding: 48px 0; }
.eyebrow { letter-spacing: 0.12em; text-transform: uppercase; color: #6b5a3e; }
h1 { font-size: 48px; margin: 8px 0 16px; }
button, input { font: inherit; }
button { background: #1f3b2d; color: #fff; border: 0; padding: 10px 18px; cursor: pointer; }
form { display: grid; gap: 10px; max-width: 360px; }
input { padding: 10px; border: 1px solid #cbbfa8; }
`
    },
    {
      path: 'script.js',
      content: `document.getElementById('cta')?.addEventListener('click', () => {
  document.getElementById('contact')?.scrollIntoView({ behavior: 'smooth' })
})

document.getElementById('contact-form')?.addEventListener('submit', (event) => {
  event.preventDefault()
  const status = document.getElementById('status')
  if (status) status.textContent = 'Message received. Demo form kaam kar raha hai.'
})
`
    },
    {
      path: 'README.md',
      content: `# ${name}

Demo website.

Open \`index.html\` in a browser.
`
    }
  ]
}

function parseFiles(text: string): Array<{ path: string; content: string }> {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1] || text
  try {
    const parsed = JSON.parse(fenced) as { files?: Array<{ path?: string; content?: string }> }
    if (!Array.isArray(parsed.files)) return []
    return parsed.files
      .filter((file) => file.path && typeof file.content === 'string')
      .map((file) => ({ path: String(file.path).replace(/^[/\\]+/, ''), content: String(file.content) }))
  } catch {
    return []
  }
}

async function writeGeneratedProject(
  folder: string,
  question: string,
  name: string,
  provider: AiProvider,
  model: string,
  apiKey: string
): Promise<void> {
  let files: Array<{ path: string; content: string }> = []
  try {
    const reply = await askAI(
      [
        {
          role: 'user',
          content: `Create a complete small project for this request: ${question}
Project folder name: ${name}
Return only JSON in this shape:
{"files":[{"path":"relative/file","content":"full file text"}]}
Include every file needed to run the project. Do not ask for a path.
If this is a website or demo, make a modern complete page with header, hero, sections, and working buttons. Use local CSS and JS only.`
        }
      ],
      { provider, model, apiKey }
    )
    files = parseFiles(reply.text || '')
  } catch {
    files = []
  }
  if (!files.length) files = fallbackFiles(question, name)
  for (const file of files) writeSafe(folder, file.path, file.content)
}

async function scaffoldVite(parent: string, name: string, template: string): Promise<boolean> {
  const created = await runCommand(
    parent,
    `npm create vite@latest ${name} -- --template ${template} --no-interactive`
  )
  if (!/exit: 0/.test(created) || !existsSync(join(parent, name, 'package.json'))) return false
  await runCommand(join(parent, name), 'npm install')
  return existsSync(join(parent, name, 'src'))
}

function writeSiteFiles(folder: string, question: string, name: string): void {
  for (const file of completeSiteFiles(question, name)) writeSafe(folder, file.path, file.content)
}

function writeReactStarter(folder: string, name: string): void {
  writeSafe(
    folder,
    'package.json',
    JSON.stringify(
      {
        name,
        private: true,
        version: '0.0.0',
        type: 'module',
        scripts: { dev: 'vite', build: 'vite build', preview: 'vite preview' },
        dependencies: { react: '^19.0.0', 'react-dom': '^19.0.0' },
        devDependencies: { vite: '^6.0.0', '@vitejs/plugin-react': '^4.3.4' }
      },
      null,
      2
    )
  )
  writeSafe(
    folder,
    'index.html',
    `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${name}</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.jsx"></script>
  </body>
</html>
`
  )
  writeSafe(
    folder,
    'vite.config.js',
    `import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()]
})
`
  )
}

function writeVueStarter(folder: string, name: string): void {
  writeSafe(
    folder,
    'package.json',
    JSON.stringify(
      {
        name,
        private: true,
        version: '0.0.0',
        type: 'module',
        scripts: { dev: 'vite', build: 'vite build', preview: 'vite preview' },
        dependencies: { vue: '^3.5.0' },
        devDependencies: { vite: '^6.0.0', '@vitejs/plugin-vue': '^5.2.0' }
      },
      null,
      2
    )
  )
  writeSafe(
    folder,
    'index.html',
    `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${name}</title>
  </head>
  <body>
    <div id="app"></div>
    <script type="module" src="/src/main.js"></script>
  </body>
</html>
`
  )
  writeSafe(
    folder,
    'vite.config.js',
    `import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()]
})
`
  )
}

function writeSvelteStarter(folder: string, name: string): void {
  writeSafe(
    folder,
    'package.json',
    JSON.stringify(
      {
        name,
        private: true,
        version: '0.0.0',
        type: 'module',
        scripts: { dev: 'vite', build: 'vite build', preview: 'vite preview' },
        devDependencies: { vite: '^6.0.0', svelte: '^5.0.0', '@sveltejs/vite-plugin-svelte': '^4.0.0' }
      },
      null,
      2
    )
  )
  writeSafe(
    folder,
    'index.html',
    `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${name}</title>
  </head>
  <body>
    <div id="app"></div>
    <script type="module" src="/src/main.js"></script>
  </body>
</html>
`
  )
  writeSafe(
    folder,
    'vite.config.js',
    `import { defineConfig } from 'vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'

export default defineConfig({
  plugins: [svelte()]
})
`
  )
}

function psQuote(value: string): string {
  return `'${value.replace(/'/g, "''")}'`
}

function zipFolder(folder: string, zipPath: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child =
      process.platform === 'win32'
        ? spawn(
            'powershell.exe',
            [
              '-NoProfile',
              '-Command',
              `$ErrorActionPreference='Stop'; Get-ChildItem -LiteralPath ${psQuote(folder)} -Force | Where-Object { $_.Name -ne 'node_modules' -and $_.Name -ne '.git' } | Compress-Archive -DestinationPath ${psQuote(zipPath)} -Force`
            ],
            { windowsHide: true }
          )
        : spawn('zip', ['-r', zipPath, '.', '-x', 'node_modules/*', '.git/*'], {
            cwd: folder,
            windowsHide: true
          })
    child.on('error', (error) => {
      reject(error)
    })
    child.on('close', (code) => {
      const ready = existsSync(zipPath) && statSync(zipPath).size > 0
      if (code === 0 && ready) resolve()
      else reject(new Error('Project zip nahi ban paya.'))
    })
  })
}

export async function createNamedProject(opts: {
  parent: string
  question: string
  provider: AiProvider
  model: string
  apiKey: string
}): Promise<{ text: string; download?: ProjectDownload; preview?: ProjectPreview; code?: string }> {
  const name = projectNameFromQuestion(opts.question)
  const folder = uniqueFolder(opts.parent, name)
  const folderName = folder.slice(opts.parent.length).replace(/^[/\\]/, '')
  mkdirSync(opts.parent, { recursive: true })

  const websiteDemo = isWebsiteDemoRequest(opts.question)
  const stack = siteStackFromQuestion(opts.question)
  let built = false
  if (websiteDemo && (stack === 'react' || stack === 'vue' || stack === 'svelte')) {
    try {
      built = await scaffoldVite(opts.parent, folderName, stack)
    } catch {
      built = false
    }
    if (!built) {
      mkdirSync(folder, { recursive: true })
      if (stack === 'react') writeReactStarter(folder, folderName)
      if (stack === 'vue') writeVueStarter(folder, folderName)
      if (stack === 'svelte') writeSvelteStarter(folder, folderName)
    }
    writeSiteFiles(folder, opts.question, folderName)
    if (!built) await runCommand(folder, 'npm install')
  } else if (websiteDemo && stack === 'next') {
    mkdirSync(folder, { recursive: true })
    writeSiteFiles(folder, opts.question, folderName)
    await runCommand(folder, 'npm install')
  } else if (websiteDemo) {
    mkdirSync(folder, { recursive: true })
    writeSiteFiles(folder, opts.question, folderName)
  } else if (/\breact\b/i.test(opts.question)) {
    try {
      built = await scaffoldVite(opts.parent, folderName, 'react')
    } catch {
      built = false
    }
    if (!built) {
      mkdirSync(folder, { recursive: true })
      await writeGeneratedProject(folder, opts.question, folderName, opts.provider, opts.model, opts.apiKey)
    }
  } else if (/\bvue\b/i.test(opts.question)) {
    try {
      built = await scaffoldVite(opts.parent, folderName, 'vue')
    } catch {
      built = false
    }
    if (!built) {
      mkdirSync(folder, { recursive: true })
      await writeGeneratedProject(folder, opts.question, folderName, opts.provider, opts.model, opts.apiKey)
    }
  } else {
    mkdirSync(folder, { recursive: true })
    await writeGeneratedProject(folder, opts.question, folderName, opts.provider, opts.model, opts.apiKey)
  }

  const zipPath = join(opts.parent, `${folderName}.zip`)
  let download: ProjectDownload | undefined
  let text = `Project folder: \`${folderName}\``
  const zipReady = (): boolean => existsSync(zipPath) && statSync(zipPath).size > 0
  try {
    await zipFolder(folder, zipPath)
  } catch {
    if (existsSync(zipPath) && !zipReady()) unlinkSync(zipPath)
    try {
      await zipFolder(folder, zipPath)
    } catch {
      if (existsSync(zipPath) && !zipReady()) unlinkSync(zipPath)
    }
  }
  if (zipReady()) {
    download = { folderName, folderPath: folder, zipPath }
  } else {
    text = [`Project folder: \`${folderName}\``, 'Project zip nahi ban paya.'].join('\n')
  }
  const code = readProjectCode(folder)
  rememberProject({ folder, folderName, download, code })
  let preview: ProjectPreview | undefined
  try {
    preview = await startProjectPreview(folder, folderName)
  } catch {
    preview = undefined
  }
  return { text, download, preview, code }
}

export function isAllowedProjectZip(zipPath: string): boolean {
  if (!zipPath || !existsSync(zipPath) || !statSync(zipPath).isFile() || statSync(zipPath).size <= 0) return false
  const resolved = resolve(zipPath).toLowerCase()
  const home = homedir().toLowerCase()
  return resolved.startsWith(home) && resolved.endsWith('.zip')
}
