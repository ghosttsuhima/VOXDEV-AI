/**
 * Unit proof for Auto classify + handoff using the real TypeScript modules.
 * Bundles with esbuild. No API keys.
 */
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { join } from 'node:path'

const root = process.cwd()
const outfile = join(root, 'out', 'auto-router-proof.mjs')
const bundled = spawnSync(
  process.platform === 'win32' ? 'npx.cmd' : 'npx',
  ['esbuild', 'electron/ai/autoRouter.ts', '--bundle', '--platform=node', '--format=esm', `--outfile=${outfile}`],
  { cwd: root, encoding: 'utf8', shell: true }
)
if (bundled.status !== 0) {
  console.error(bundled.stdout || bundled.stderr)
  process.exit(1)
}

const m = await import(pathToFileURL(outfile).href)
const agents = [
  { id: 'g', name: 'KeepGroq', provider: 'groq', apiKey: 'x' },
  { id: 'o', name: 'Google', provider: 'google', apiKey: 'x' },
  { id: 'm', name: 'GLM 5.3', provider: 'openrouter', apiKey: 'x' },
  { id: 'u', name: 'NVIDIA: Nemotron 3 Ultra', provider: 'openrouter', apiKey: 'x' }
]

const chat = m.classifyTask('hello there')
const code = m.classifyTask('Write a TypeScript debounce function')
const chatChain = m.buildAutoChain(chat, agents)
const codeChain = m.buildAutoChain(code, agents)
if (chat !== 'chat') throw new Error(`expected chat, got ${chat}`)
if (code !== 'code') throw new Error(`expected code, got ${code}`)
if (chatChain[0]?.name !== 'Google') throw new Error(`chat chain started with ${chatChain[0]?.name}`)
if (codeChain[0]?.name !== 'KeepGroq') throw new Error(`code chain started with ${codeChain[0]?.name}`)

let calls = 0
const handed = await m.runWithContextHandoff({
  messages: [{ role: 'user', content: 'Write a TypeScript debounce function' }],
  chain: codeChain,
  run: async (attempt, messages) => {
    calls += 1
    if (!messages.some((item) => item.role === 'user' && /debounce/.test(item.content))) {
      throw new Error('history lost')
    }
    if (calls === 1) throw new Error('429 rate limit mock')
    return { text: `continued on ${attempt.name}` }
  }
})
if (!handed.resumedFrom) throw new Error('missing resumedFrom')
const label = m.autoRouteLabel({
  agentName: handed.used.name,
  resumedFrom: handed.resumedFrom.name
})
if (!label.startsWith('Auto → resumed by ')) throw new Error(label)
console.log(
  JSON.stringify(
    {
      chat,
      code,
      chatFirst: chatChain[0].name,
      codeFirst: codeChain[0].name,
      handoff: label
    },
    null,
    2
  )
)
console.log('PROOF_OK')
