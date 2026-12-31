import { createServer } from 'node:http'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { TEAM_AGENTS, PROVIDER_ENV, findTeamAgent } from './agents.mjs'
import { confirmTeamWake, elevenLabsReady, speakTeamText, transcribeTeamSpeech } from './voice.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const LOCAL_TEAM_FILE = join(ROOT, '.team-api.local.json')
const PORT = Number(process.env.PORT || 8787)
const HOST = process.env.HOST || '0.0.0.0'
const MAX_BODY = 8_000_000
const RATE_WINDOW_MS = 60_000
const RATE_MAX = 60

const UPSTREAM = {
  groq: 'https://api.groq.com/openai/v1',
  google: 'https://generativelanguage.googleapis.com/v1beta',
  openrouter: 'https://openrouter.ai/api/v1',
  nvidia: 'https://integrate.api.nvidia.com/v1',
  openai: 'https://api.openai.com/v1'
}

const hits = new Map()

function envValue(name) {
  const direct = process.env[name]?.trim()
  if (direct) return direct
  const files = [join(ROOT, '.env'), join(ROOT, 'api', '.env')]
  for (const file of files) {
    if (!existsSync(file)) continue
    const text = readFileSync(file, 'utf8')
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim()
      if (!trimmed || trimmed.startsWith('#')) continue
      const eq = trimmed.indexOf('=')
      if (eq < 0) continue
      if (trimmed.slice(0, eq).trim() !== name) continue
      let value = trimmed.slice(eq + 1).trim()
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1).trim()
      }
      if (value) return value
    }
  }
  return ''
}

function readLocalTeamFile() {
  if (!existsSync(LOCAL_TEAM_FILE)) return {}
  try {
    const raw = JSON.parse(readFileSync(LOCAL_TEAM_FILE, 'utf8'))
    return raw && typeof raw === 'object' ? raw : {}
  } catch {
    return {}
  }
}

function teamToken() {
  const fromEnv = envValue('VOXDEV_TEAM_TOKEN')
  if (fromEnv) return fromEnv
  const local = readLocalTeamFile()
  if (typeof local.token === 'string' && local.token.trim()) return local.token.trim()
  if (process.env.RENDER) return ''
  const token = randomBytes(24).toString('hex')
  const next = { ...local, token }
  writeFileSync(LOCAL_TEAM_FILE, `${JSON.stringify(next, null, 2)}\n`, 'utf8')
  return token
}

function providerKey(provider) {
  const envName = PROVIDER_ENV[provider]
  return envName ? envValue(envName) : ''
}

function readyProviders() {
  return {
    groq: Boolean(providerKey('groq')),
    google: Boolean(providerKey('google')),
    openrouter: Boolean(providerKey('openrouter')),
    nvidia: Boolean(providerKey('nvidia')),
    openai: Boolean(providerKey('openai'))
  }
}

function publicAgents() {
  const ready = readyProviders()
  return TEAM_AGENTS.filter((agent) => ready[agent.provider]).map((agent) => ({
    name: agent.name,
    provider: agent.provider,
    model: agent.model,
    role: agent.role
  }))
}

function json(res, status, body) {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'authorization, content-type',
    'access-control-allow-methods': 'GET, POST, OPTIONS'
  })
  res.end(payload)
}

function clientIp(req) {
  const forwarded = req.headers['x-forwarded-for']
  if (typeof forwarded === 'string' && forwarded.trim()) return forwarded.split(',')[0].trim()
  return req.socket.remoteAddress || 'unknown'
}

function allowRate(ip) {
  const now = Date.now()
  const row = hits.get(ip) || []
  const recent = row.filter((stamp) => now - stamp < RATE_WINDOW_MS)
  if (recent.length >= RATE_MAX) {
    hits.set(ip, recent)
    return false
  }
  recent.push(now)
  hits.set(ip, recent)
  return true
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY) {
        reject(new Error('Request too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

function bearer(req) {
  const header = req.headers.authorization
  if (typeof header !== 'string') return ''
  const match = header.match(/^Bearer\s+(.+)$/i)
  return match ? match[1].trim() : ''
}

function tokenOk(given) {
  const expected = teamToken()
  if (!expected || !given) return false
  const a = Buffer.from(given)
  const b = Buffer.from(expected)
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

function allowedPath(provider, method, path) {
  const clean = String(path || '').split('?')[0]
  if (provider === 'google') {
    if (method === 'GET' && clean === '/models') return true
    return method === 'POST' && /^\/models\/[^/]+:generateContent$/.test(clean)
  }
  if (method === 'GET' && clean === '/models') return true
  if (method === 'POST' && clean === '/chat/completions') return true
  if (provider === 'openrouter' && method === 'POST' && clean === '/decisions') return true
  return false
}

function upstreamHeaders(provider, key) {
  const headers = { 'content-type': 'application/json' }
  if (provider === 'google') headers['x-goog-api-key'] = key
  else headers.authorization = `Bearer ${key}`
  if (provider === 'openrouter') {
    headers['HTTP-Referer'] = 'https://github.com/ghosttsuhima/VOXDEV-AI'
    headers['X-Title'] = 'VOXDEV-AI'
  }
  return headers
}

async function forwardProvider(provider, method, path, body) {
  const key = providerKey(provider)
  if (!key) {
    const error = new Error(`${provider} is not configured on the team server`)
    error.status = 503
    throw error
  }
  const url = `${UPSTREAM[provider]}${path}`
  const res = await fetch(url, {
    method,
    headers: upstreamHeaders(provider, key),
    body: method === 'GET' ? undefined : JSON.stringify(body ?? {})
  })
  const raw = await res.text()
  return { status: res.status, raw, contentType: res.headers.get('content-type') || 'application/json' }
}

function chatTextFromOpenAi(data) {
  const message = data?.choices?.[0]?.message
  if (!message) return ''
  if (typeof message.content === 'string' && message.content.trim()) return message.content
  if (typeof message.reasoning === 'string') return message.reasoning
  if (typeof message.reasoning_content === 'string') return message.reasoning_content
  return ''
}

function chatTextFromGemini(data) {
  const parts = data?.candidates?.[0]?.content?.parts
  if (!Array.isArray(parts)) return ''
  return parts.map((part) => (typeof part?.text === 'string' ? part.text : '')).join('').trim()
}

async function runAgentChat(agent, messages) {
  if (agent.role !== 'chat') {
    const error = new Error(`${agent.name} is not a chat agent`)
    error.status = 400
    throw error
  }
  if (agent.provider === 'google') {
    const posted = await forwardProvider(
      'google',
      'POST',
      `/models/${encodeURIComponent(agent.model)}:generateContent`,
      {
        contents: messages
          .filter((message) => message.role === 'user' || message.role === 'assistant')
          .map((message) => ({
            role: message.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: message.content }]
          })),
        generationConfig: { maxOutputTokens: 8192 }
      }
    )
    let data = {}
    try {
      data = JSON.parse(posted.raw)
    } catch {
      data = {}
    }
    if (posted.status < 200 || posted.status >= 300) {
      const error = new Error(data?.error?.message || `Google error ${posted.status}`)
      error.status = posted.status
      throw error
    }
    return chatTextFromGemini(data)
  }

  const body = {
    model: agent.model,
    messages,
    temperature: 0.2,
    max_tokens: agent.model === 'z-ai/glm-5.3-flash' ? 16384 : 8192
  }
  if (agent.model === 'liquid/lfm-3-1.7b:free' || agent.model.includes('flint')) {
    body.reasoning = { enabled: true }
  }
  if (agent.model.includes('intellect-4')) body.reasoning = { effort: 'high' }
  if (agent.model === 'z-ai/glm-5.3-flash') {
    body.reasoning_effort = 'high'
    body.chat_template_kwargs = { clear_thinking: true }
  }
  const posted = await forwardProvider(agent.provider, 'POST', '/chat/completions', body)
  let data = {}
  try {
    data = JSON.parse(posted.raw)
  } catch {
    data = {}
  }
  if (posted.status < 200 || posted.status >= 300) {
    const error = new Error(data?.error?.message || `${agent.provider} error ${posted.status}`)
    error.status = posted.status
    throw error
  }
  return chatTextFromOpenAi(data)
}

function parseJson(raw) {
  if (!raw) return {}
  return JSON.parse(raw)
}

const server = createServer(async (req, res) => {
  try {
    if (req.method === 'OPTIONS') {
      json(res, 204, {})
      return
    }
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`)
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/health')) {
      const ready = readyProviders()
      json(res, 200, {
        ok: true,
        service: 'voxdev-team-api',
        agents: publicAgents().map((agent) => agent.name),
        providers: ready,
        voice: elevenLabsReady() || Boolean(providerKey('openai'))
      })
      return
    }

    if (!allowRate(clientIp(req))) {
      json(res, 429, { ok: false, error: 'Too many requests' })
      return
    }
    if (!tokenOk(bearer(req))) {
      json(res, 401, { ok: false, error: 'Team access required' })
      return
    }

    if (req.method === 'GET' && url.pathname === '/v1/agents') {
      json(res, 200, {
        ok: true,
        agents: publicAgents(),
        providers: readyProviders(),
        voice: elevenLabsReady() || Boolean(providerKey('openai'))
      })
      return
    }

    if (req.method === 'POST' && url.pathname === '/v1/voice/stt') {
      const result = await transcribeTeamSpeech(parseJson(await readBody(req)))
      json(res, 200, result)
      return
    }

    if (req.method === 'POST' && url.pathname === '/v1/voice/wake') {
      const result = await confirmTeamWake(parseJson(await readBody(req)))
      json(res, 200, result)
      return
    }

    if (req.method === 'POST' && url.pathname === '/v1/voice/tts') {
      const result = await speakTeamText(parseJson(await readBody(req)))
      json(res, 200, result)
      return
    }

    if (req.method === 'POST' && url.pathname === '/v1/chat') {
      const payload = parseJson(await readBody(req))
      const agent = findTeamAgent(payload.agent)
      if (!agent) {
        json(res, 404, { ok: false, error: 'Unknown agent' })
        return
      }
      if (!providerKey(agent.provider)) {
        json(res, 503, { ok: false, error: `${agent.name} is not ready on the team server` })
        return
      }
      const messages = Array.isArray(payload.messages)
        ? payload.messages
            .filter((message) => message && typeof message.content === 'string')
            .map((message) => ({
              role: message.role === 'assistant' || message.role === 'system' ? message.role : 'user',
              content: message.content
            }))
        : []
      const question = typeof payload.question === 'string' ? payload.question.trim() : ''
      if (question) messages.push({ role: 'user', content: question })
      if (!messages.length) {
        json(res, 400, { ok: false, error: 'Empty question' })
        return
      }
      const text = await runAgentChat(agent, messages)
      json(res, 200, { ok: true, agent: agent.name, text })
      return
    }

    if (req.method === 'POST' && url.pathname === '/v1/proxy') {
      const payload = parseJson(await readBody(req))
      const provider = payload.provider
      const method = payload.method === 'GET' ? 'GET' : 'POST'
      const path = typeof payload.path === 'string' ? payload.path : ''
      if (!UPSTREAM[provider] || !allowedPath(provider, method, path)) {
        json(res, 400, { ok: false, error: 'Unsupported provider call' })
        return
      }
      const posted = await forwardProvider(provider, method, path, payload.body)
      res.writeHead(posted.status, {
        'content-type': posted.contentType,
        'cache-control': 'no-store',
        'access-control-allow-origin': '*'
      })
      res.end(posted.raw)
      return
    }

    json(res, 404, { ok: false, error: 'Not found' })
  } catch (error) {
    const status = error && typeof error === 'object' && 'status' in error ? Number(error.status) || 500 : 500
    const message = error instanceof Error ? error.message : 'Server error'
    json(res, status, { ok: false, error: message })
  }
})

teamToken()
server.listen(PORT, HOST, () => {
  console.log(`VOXDEV team API listening on ${HOST}:${PORT}`)
})
