import { app, BrowserWindow } from 'electron'
import { spawn, type ChildProcessWithoutNullStreams, execFile } from 'child_process'
import { createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'fs'
import { join } from 'path'
import { createServer } from 'net'
import https from 'https'
import http from 'http'
import { applyProductBranding, seedWorkbenchUserSettings } from './voxdevBranding'
import { ensureLanguageExtensions } from './languageExtensions'

export const CODE_SERVER_VERSION = '4.150.0'

interface CodeServerInstance {
  port: number
  url: string
  folderPath: string
  process: ChildProcessWithoutNullStreams
  windows: Set<number>
}

let shared: CodeServerInstance | null = null
let ensurePromise: Promise<CodeServerLaunch> | null = null
/** Serialize starts so React StrictMode / dual mounts cannot spawn two servers. */
let startLock: Promise<{ url: string; port: number }> | null = null

function cacheRoot(): string {
  return join(app.getPath('userData'), 'code-server-runtime')
}

function versionRoot(): string {
  return join(cacheRoot(), `v${CODE_SERVER_VERSION}`)
}

function platformAsset(): { name: string; url: string } {
  const version = CODE_SERVER_VERSION
  if (process.platform === 'win32') {
    const name = `code-server-${version}-windows-amd64.tar.gz`
    return {
      name,
      url: `https://github.com/coder/code-server/releases/download/v${version}/${name}`
    }
  }
  if (process.platform === 'darwin') {
    const arch = process.arch === 'arm64' ? 'macos-arm64' : 'macos-amd64'
    const name = `code-server-${version}-${arch}.tar.gz`
    return {
      name,
      url: `https://github.com/coder/code-server/releases/download/v${version}/${name}`
    }
  }
  const arch = process.arch === 'arm64' ? 'linux-arm64' : 'linux-amd64'
  const name = `code-server-${version}-${arch}.tar.gz`
  return {
    name,
    url: `https://github.com/coder/code-server/releases/download/v${version}/${name}`
  }
}

interface CodeServerLaunch {
  /** Executable (bundled node on Windows standalone, or bin/code-server elsewhere). */
  command: string
  /** Args prefix before code-server flags (Windows: package root path). */
  prefixArgs: string[]
  /** Install root (contains lib/vscode/product.json). */
  packageRoot: string
}

function findPackageRoot(root: string): string | null {
  if (!existsSync(root)) return null
  const queue = [root]
  while (queue.length) {
    const dir = queue.shift()!
    let entries: string[] = []
    try {
      entries = readdirSync(dir)
    } catch {
      continue
    }
    const hasPackage = existsSync(join(dir, 'package.json'))
    const nodeBin =
      process.platform === 'win32' ? join(dir, 'lib', 'node.exe') : join(dir, 'lib', 'node')
    const shBin = join(dir, 'bin', process.platform === 'win32' ? 'code-server.cmd' : 'code-server')
    if (hasPackage && existsSync(shBin)) {
      if (existsSync(nodeBin)) {
        return dir
      }
      return dir
    }
    for (const name of entries) {
      const full = join(dir, name)
      try {
        if (statSync(full).isDirectory()) queue.push(full)
      } catch {
        /* skip */
      }
    }
  }
  return null
}

function launchFromRoot(packageRoot: string): CodeServerLaunch | null {
  if (!packageRoot || !existsSync(packageRoot)) return null
  const winNode = join(packageRoot, 'lib', 'node.exe')
  const unixNode = join(packageRoot, 'lib', 'node')
  // Never return *.cmd/*.bat on modern Node/Electron — spawn EINVAL (CVE-2024-27980).
  if (process.platform === 'win32') {
    if (!existsSync(winNode)) return null
    return { command: winNode, prefixArgs: [packageRoot], packageRoot }
  }
  if (existsSync(unixNode)) {
    return { command: unixNode, prefixArgs: [packageRoot], packageRoot }
  }
  const shBin = join(packageRoot, 'bin', 'code-server')
  if (existsSync(shBin)) {
    return { command: shBin, prefixArgs: [], packageRoot }
  }
  return null
}

function spawnCodeServerProcess(
  launch: CodeServerLaunch,
  args: string[]
): ChildProcessWithoutNullStreams {
  const spawnOpts = {
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'] as Array<'ignore' | 'pipe'>,
    env: {
      ...process.env,
      VSCODE_IPC_HOOK_CLI: ''
    }
  }

  try {
    const child = spawn(launch.command, args, spawnOpts) as ChildProcessWithoutNullStreams
    // Surface async spawn failures (some platforms emit instead of throw).
    child.on('error', (error) => {
      console.error('[code-server] child error:', error)
    })
    return child
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (process.platform === 'win32' && /EINVAL/i.test(message)) {
      // Last-resort: cmd.exe /d /s /c with quoted node + args (still avoids spawning .cmd as the image).
      const quoted = [launch.command, ...args].map((part) => `"${part.replaceAll('"', '\\"')}"`).join(' ')
      return spawn('cmd.exe', ['/d', '/s', '/c', quoted], {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'] as Array<'ignore' | 'pipe'>,
        windowsVerbatimArguments: true,
        env: {
          ...process.env,
          VSCODE_IPC_HOOK_CLI: ''
        }
      }) as ChildProcessWithoutNullStreams
    }
    throw new Error(
      `spawn failed for ${launch.command}\nargs: ${args.join(' ')}\n${message}`
    )
  }
}

function findLaunch(root: string): CodeServerLaunch | null {
  const packageRoot = findPackageRoot(root)
  return packageRoot ? launchFromRoot(packageRoot) : null
}

/** Prefer already-extracted cache under LocalAppData from a previous VOXDEV download. */
function findExternalCacheLaunch(): CodeServerLaunch | null {
  if (process.platform !== 'win32') return null
  const local = process.env.LOCALAPPDATA
  if (!local) return null
  const packageRoot = join(
    local,
    'voxdev-ai',
    'code-server',
    `v${CODE_SERVER_VERSION}`,
    `code-server-${CODE_SERVER_VERSION}-windows-amd64`
  )
  return launchFromRoot(packageRoot)
}

function downloadFile(url: string, dest: string, onProgress?: (pct: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const get = (target: string, redirects = 0): void => {
      if (redirects > 5) {
        reject(new Error('Too many redirects downloading code-server'))
        return
      }
      const lib = target.startsWith('https') ? https : http
      const req = lib.get(target, (res) => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume()
          get(res.headers.location, redirects + 1)
          return
        }
        if (res.statusCode !== 200) {
          reject(new Error(`Download failed: HTTP ${res.statusCode}`))
          res.resume()
          return
        }
        const total = Number(res.headers['content-length'] || 0)
        let received = 0
        const out = createWriteStream(dest)
        res.on('data', (chunk: Buffer) => {
          received += chunk.length
          if (total > 0 && onProgress) onProgress(Math.min(99, Math.round((received / total) * 100)))
        })
        res.pipe(out)
        out.on('finish', () => {
          out.close()
          onProgress?.(100)
          resolve()
        })
        out.on('error', reject)
      })
      req.on('error', reject)
    }
    get(url)
  })
}

async function extractTarGz(archive: string, dest: string): Promise<void> {
  mkdirSync(dest, { recursive: true })
  // Prefer system tar on Windows 10+ / macOS / Linux (handles large archives well).
  await new Promise<void>((resolve, reject) => {
    execFile('tar', ['-xzf', archive, '-C', dest], (error) => {
      if (error) reject(error)
      else resolve()
    })
  })
}

export type EnsureProgress = { phase: 'checking' | 'downloading' | 'extracting' | 'ready'; percent?: number }

export async function ensureCodeServerBinary(
  onProgress?: (progress: EnsureProgress) => void
): Promise<CodeServerLaunch> {
  if (ensurePromise) return ensurePromise

  ensurePromise = (async () => {
    onProgress?.({ phase: 'checking' })
    const external = findExternalCacheLaunch()
    if (external) {
      onProgress?.({ phase: 'ready', percent: 100 })
      return external
    }

    const existing = findLaunch(versionRoot())
    if (existing) {
      onProgress?.({ phase: 'ready', percent: 100 })
      return existing
    }

    const { name, url } = platformAsset()
    mkdirSync(cacheRoot(), { recursive: true })
    const archivePath = join(cacheRoot(), name)
    const extractPath = versionRoot()
    const tmpExtract = join(cacheRoot(), `extract-${CODE_SERVER_VERSION}-tmp`)

    if (!existsSync(archivePath) || statSync(archivePath).size < 1_000_000) {
      onProgress?.({ phase: 'downloading', percent: 0 })
      const partial = `${archivePath}.partial`
      if (existsSync(partial)) rmSync(partial, { force: true })
      await downloadFile(url, partial, (percent) => onProgress?.({ phase: 'downloading', percent }))
      renameSync(partial, archivePath)
    }

    onProgress?.({ phase: 'extracting', percent: 0 })
    if (existsSync(tmpExtract)) rmSync(tmpExtract, { recursive: true, force: true })
    await extractTarGz(archivePath, tmpExtract)
    if (existsSync(extractPath)) rmSync(extractPath, { recursive: true, force: true })
    renameSync(tmpExtract, extractPath)

    const launch = findLaunch(extractPath)
    if (!launch) {
      throw new Error('code-server binary not found after extract')
    }
    onProgress?.({ phase: 'ready', percent: 100 })
    return launch
  })()

  try {
    return await ensurePromise
  } catch (error) {
    ensurePromise = null
    throw error
  }
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      server.close(() => {
        if (address && typeof address === 'object') resolve(address.port)
        else reject(new Error('Could not allocate port'))
      })
    })
    server.on('error', reject)
  })
}

function waitForHttp(url: string, timeoutMs = 60000): Promise<void> {
  const started = Date.now()
  return new Promise((resolve, reject) => {
    const tick = (): void => {
      const req = http.get(url, (res) => {
        res.resume()
        if (res.statusCode && res.statusCode < 500) {
          resolve()
          return
        }
        if (Date.now() - started > timeoutMs) {
          reject(new Error('Timed out waiting for code-server'))
          return
        }
        setTimeout(tick, 400)
      })
      req.on('error', () => {
        if (Date.now() - started > timeoutMs) {
          reject(new Error('Timed out waiting for code-server'))
          return
        }
        setTimeout(tick, 400)
      })
    }
    tick()
  })
}

function userDataDir(): string {
  return join(app.getPath('userData'), 'code-server-data')
}

function extensionsDir(): string {
  return join(app.getPath('userData'), 'code-server-extensions')
}

export async function startCodeServerForFolder(
  folderPath: string,
  ownerWindowId: number,
  onProgress?: (progress: EnsureProgress) => void,
  openFilePath?: string | null
): Promise<{ url: string; port: number }> {
  // Join an in-flight start so StrictMode double-mount cannot spawn two servers.
  if (startLock) {
    await startLock
    if (shared && !shared.process.killed && shared.folderPath === folderPath) {
      shared.windows.add(ownerWindowId)
      return { url: shared.url, port: shared.port }
    }
  }

  if (shared && !shared.process.killed) {
    shared.windows.add(ownerWindowId)
    if (shared.folderPath !== folderPath) {
      await stopCodeServer()
    } else {
      return { url: shared.url, port: shared.port }
    }
  }

  const run = (async (): Promise<{ url: string; port: number }> => {
    // Re-check after awaiting the lock queue.
    if (shared && !shared.process.killed && shared.folderPath === folderPath) {
      shared.windows.add(ownerWindowId)
      return { url: shared.url, port: shared.port }
    }

    const launch = await ensureCodeServerBinary(onProgress)
    applyProductBranding(launch.packageRoot)
    const port = await freePort()
    const dataDir = userDataDir()
    mkdirSync(dataDir, { recursive: true })
    mkdirSync(extensionsDir(), { recursive: true })
    seedWorkbenchUserSettings(dataDir)

    // Install popular Open VSX language extensions in the background.
    void ensureLanguageExtensions(launch, dataDir).catch((error) => {
      console.warn(
        '[workbench] language extensions install failed:',
        error instanceof Error ? error.message : String(error)
      )
    })

    // Folder first so the web client binds a real workspace. Optional file opens
    // immediately in the editor (avoids blank empty-group first paint).
    const args = [
      ...launch.prefixArgs,
      '--auth',
      'none',
      '--bind-addr',
      `127.0.0.1:${port}`,
      '--user-data-dir',
      dataDir,
      '--extensions-dir',
      extensionsDir(),
      '--disable-telemetry',
      '--disable-update-check',
      '--disable-workspace-trust',
      '--disable-getting-started-override',
      '--app-name',
      'VOXDEV AI',
      folderPath
    ]
    if (openFilePath && existsSync(openFilePath)) {
      args.push(openFilePath)
    }

    let child: ChildProcessWithoutNullStreams
    try {
      child = spawnCodeServerProcess(launch, args)
    } catch (error) {
      throw new Error(
        `Failed to spawn code-server (${launch.command}).\n${error instanceof Error ? error.message : String(error)}`
      )
    }

    let bootLog = ''
    const spawnErrors: string[] = []
    child.on('error', (error) => {
      spawnErrors.push(error.message)
      bootLog += `\r\n[spawn error] ${error.message}\r\n`
    })
    child.stdout?.on('data', (chunk: Buffer) => {
      bootLog += chunk.toString('utf8')
    })
    child.stderr?.on('data', (chunk: Buffer) => {
      bootLog += chunk.toString('utf8')
    })

    const url = `http://127.0.0.1:${port}/`
    try {
      await waitForHttp(url)
    } catch (error) {
      try {
        child.kill()
      } catch {
        /* ignore */
      }
      const detail =
        spawnErrors.join('; ') || (error instanceof Error ? error.message : String(error))
      throw new Error(
        `code-server failed to start (${launch.command}).\n${detail}\n${bootLog.slice(-2000)}`
      )
    }

    // VS Code web expects a remote path like /C:/Projects/foo (leading slash + forward slashes).
    const posix = folderPath.replace(/\\/g, '/')
    const remotePath = /^[A-Za-z]:/.test(posix) ? `/${posix}` : posix
    const openUrl = `${url}?folder=${encodeURIComponent(remotePath)}`

    shared = {
      port,
      url: openUrl,
      folderPath,
      process: child,
      windows: new Set([ownerWindowId])
    }

    child.on('exit', () => {
      if (shared?.process === child) shared = null
    })

    console.log(`[workbench] listening on ${openUrl} workspace=${folderPath}`)

    return { url: openUrl, port }
  })()

  startLock = run.finally(() => {
    startLock = null
  })
  return run
}

export async function stopCodeServer(): Promise<void> {
  if (!shared) return
  const proc = shared.process
  shared = null
  await new Promise<void>((resolve) => {
    const done = (): void => resolve()
    proc.once('exit', done)
    try {
      proc.kill()
    } catch {
      done()
      return
    }
    setTimeout(() => {
      try {
        proc.kill('SIGKILL')
      } catch {
        /* ignore */
      }
      done()
    }, 2000)
  })
}

export function releaseCodeServerWindow(windowId: number): void {
  if (!shared) return
  shared.windows.delete(windowId)
  if (shared.windows.size === 0) {
    void stopCodeServer()
  }
}

export function attachCodeServerLifecycle(win: BrowserWindow): void {
  win.on('closed', () => {
    releaseCodeServerWindow(win.id)
  })
}
