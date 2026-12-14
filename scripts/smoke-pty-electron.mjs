import { createRequire } from 'module'
const require = createRequire(import.meta.url)

try {
  const pty = require('node-pty')
  const term = pty.spawn('powershell.exe', ['-NoLogo', '-Command', 'Write-Output ELECTRON-PTY-OK'], {
    name: 'xterm-color',
    cols: 40,
    rows: 10,
    cwd: process.cwd()
  })
  let out = ''
  term.onData((d) => {
    out += d
  })
  term.onExit(() => {
    console.log(out.includes('ELECTRON-PTY-OK') ? 'electron-pty:ok' : 'electron-pty:miss')
    console.log('modules', process.versions.modules)
    process.exit(out.includes('ELECTRON-PTY-OK') ? 0 : 2)
  })
  setTimeout(() => {
    console.log('electron-pty:timeout', out.slice(0, 80))
    try {
      term.kill()
    } catch {}
    process.exit(3)
  }, 4000)
} catch (error) {
  console.error('electron-pty:fail', error && error.message)
  process.exit(1)
}
