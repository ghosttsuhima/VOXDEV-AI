import { spawn } from 'child_process'
import { existsSync, mkdirSync, readdirSync, writeFileSync, readFileSync } from 'fs'
import { join } from 'path'
import { app } from 'electron'

/**
 * Curated Open VSX language extensions for the embedded code-server engine.
 * One primary pack per popular language (+ a few shared web/format helpers).
 * IDs must resolve on https://open-vsx.org (not the Microsoft Marketplace).
 */
export const VOXDEV_LANGUAGE_EXTENSIONS = [
  // JavaScript / TypeScript
  'dbaeumer.vscode-eslint',
  'esbenp.prettier-vscode',

  // Python
  'ms-python.python',

  // Java
  'redhat.java',

  // C / C++ (clangd — Microsoft C/C++ tools are Marketplace-only)
  'llvm-vs-code-extensions.vscode-clangd',

  // C#
  'muhammad-sammy.csharp',

  // Go
  'golang.Go',

  // Rust
  'rust-lang.rust-analyzer',

  // PHP
  'bmewburn.vscode-intelephense-client',

  // Ruby (solargraph — broader engine range than Shopify.ruby-lsp ^1.138)
  'castwide.solargraph',

  // HTML / CSS
  'ecmel.vscode-html-css',
  'formulahendry.auto-rename-tag',
  'bradlc.vscode-tailwindcss',

  // XML
  'redhat.vscode-xml',

  // JSON / YAML / TOML
  'redhat.vscode-yaml',
  'tamasfe.even-better-toml',

  // Markdown
  'yzhang.markdown-all-in-one',

  // SQL
  'mtxr.sqltools',

  // Kotlin
  'fwcd.kotlin',

  // Swift
  'swiftlang.swift-vscode',

  // Dart / Flutter (common mobile)
  'Dart-Code.dart-code',

  // Shared quality-of-life
  'EditorConfig.EditorConfig',
  'usernamehw.errorlens'
] as const

/** Marker schema version — bump when the curated list grows so installs resume. */
const MARKER_VERSION = 2

const OPEN_VSX_GALLERY = {
  serviceUrl: 'https://open-vsx.org/vscode/gallery',
  itemUrl: 'https://open-vsx.org/vscode/item',
  resourceUrlTemplate: 'https://open-vsx.org/vscode/unpkg/{publisher}/{name}/{version}/{path}'
}

export function extensionsDir(): string {
  return join(app.getPath('userData'), 'code-server-extensions')
}

export function openVsxGalleryEnv(): NodeJS.ProcessEnv {
  return {
    ...process.env,
    EXTENSIONS_GALLERY: JSON.stringify(OPEN_VSX_GALLERY)
  }
}

function markerPath(): string {
  return join(extensionsDir(), '.voxdev-lang-exts.json')
}

function alreadyInstalled(id: string): boolean {
  const dir = extensionsDir()
  if (!existsSync(dir)) return false
  const needle = id.toLowerCase()
  try {
    return readdirSync(dir).some((name) => name.toLowerCase().startsWith(needle + '-'))
  } catch {
    return false
  }
}

function readMarker(): { version?: number; installed: string[]; attemptedAt?: string } {
  const path = markerPath()
  if (!existsSync(path)) return { installed: [] }
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as {
      version?: number
      installed: string[]
      attemptedAt?: string
    }
  } catch {
    return { installed: [] }
  }
}

function writeMarker(installed: string[]): void {
  mkdirSync(extensionsDir(), { recursive: true })
  writeFileSync(
    markerPath(),
    JSON.stringify(
      { version: MARKER_VERSION, installed, attemptedAt: new Date().toISOString() },
      null,
      2
    ),
    'utf8'
  )
}

function timeoutFor(extensionId: string): number {
  const id = extensionId.toLowerCase()
  // Language servers / packs that download large binaries.
  if (id.includes('java') || id.includes('csharp') || id.includes('python')) return 180_000
  if (id.includes('rust-analyzer') || id.includes('clangd') || id.includes('kotlin')) return 150_000
  if (id.includes('golang') || id.includes('swift') || id.includes('dart')) return 120_000
  return 90_000
}

function installOne(
  launch: { command: string; prefixArgs: string[] },
  extensionId: string,
  userDataDir: string,
  timeoutMs: number
): Promise<{ id: string; ok: boolean; detail: string }> {
  return new Promise((resolve) => {
    const args = [
      ...launch.prefixArgs,
      '--install-extension',
      extensionId,
      '--extensions-dir',
      extensionsDir(),
      '--user-data-dir',
      userDataDir,
      '--force'
    ]
    const child = spawn(launch.command, args, {
      windowsHide: true,
      env: openVsxGalleryEnv()
    })
    let log = ''
    const timer = setTimeout(() => {
      try {
        child.kill()
      } catch {
        /* ignore */
      }
      resolve({ id: extensionId, ok: false, detail: `timeout after ${timeoutMs}ms\n${log.slice(-500)}` })
    }, timeoutMs)
    child.stdout?.on('data', (c: Buffer) => {
      log += c.toString('utf8')
    })
    child.stderr?.on('data', (c: Buffer) => {
      log += c.toString('utf8')
    })
    child.on('error', (error) => {
      clearTimeout(timer)
      resolve({ id: extensionId, ok: false, detail: error.message })
    })
    child.on('exit', (code) => {
      clearTimeout(timer)
      const ok = code === 0 || alreadyInstalled(extensionId)
      resolve({
        id: extensionId,
        ok,
        detail: ok ? 'installed' : `exit ${code}\n${log.slice(-500)}`
      })
    })
  })
}

let installInFlight: Promise<{ installed: string[]; skipped: string[]; failed: string[] }> | null =
  null

/**
 * Ensure curated language extensions are present under the code-server extensions dir.
 * Safe to call in the background; skips IDs already on disk. Continues past failures.
 * Concurrent callers share one in-flight install pass.
 */
export async function ensureLanguageExtensions(
  launch: { command: string; prefixArgs: string[] },
  userDataDir: string
): Promise<{ installed: string[]; skipped: string[]; failed: string[] }> {
  if (installInFlight) return installInFlight
  installInFlight = (async () => {
    mkdirSync(extensionsDir(), { recursive: true })
    const marker = readMarker()
    // Keep prior successes even if the curated list grew (version bump).
    const installed: string[] = [...(marker.installed || [])]
    const skipped: string[] = []
    const failed: string[] = []

    for (const id of VOXDEV_LANGUAGE_EXTENSIONS) {
      if (alreadyInstalled(id) || installed.includes(id)) {
        skipped.push(id)
        if (!installed.includes(id)) installed.push(id)
        continue
      }
      const timeoutMs = timeoutFor(id)
      console.log(`[workbench] installing extension ${id}…`)
      const result = await installOne(launch, id, userDataDir, timeoutMs)
      if (result.ok) {
        installed.push(id)
        writeMarker(installed)
        console.log(`[workbench] extension ok ${id}`)
      } else {
        failed.push(id)
        console.warn(`[workbench] extension failed ${id}: ${result.detail}`)
      }
    }

    writeMarker(installed)
    return { installed, skipped, failed }
  })().finally(() => {
    installInFlight = null
  })
  return installInFlight
}
