import fs from 'node:fs'

for (const f of ['electron/preload.ts', 'src/renderer/src/types/electron.d.ts']) {
  let s = fs.readFileSync(f, 'utf8')
  s = s.replaceAll("'groq' | 'google'", "'groq' | 'google' | 'openrouter'")
  s = s.replace(
    /hasGoogleKey: boolean(\r?\n)/g,
    'hasGoogleKey: boolean$1    hasOpenRouterKey: boolean$1'
  )
  s = s.replace(
    /hasGoogleKey\?: boolean(\r?\n)/g,
    'hasGoogleKey?: boolean$1    hasOpenRouterKey?: boolean$1'
  )
  // Deduplicate if run twice
  s = s.replace(
    /(hasOpenRouterKey: boolean\r?\n)(\s*hasOpenRouterKey: boolean\r?\n)+/g,
    '$1'
  )
  s = s.replace(
    /(hasOpenRouterKey\?: boolean\r?\n)(\s*hasOpenRouterKey\?: boolean\r?\n)+/g,
    '$1'
  )
  fs.writeFileSync(f, s)
  console.log('patched', f)
}
