import 'dotenv/config'

/**
 * End-to-end smoke test against a running server (npm run dev).
 * Exercises auth, runtime config, preflight/report, and every admin route.
 */
const BASE = process.env.SMOKE_BASE_URL || `http://127.0.0.1:${process.env.PORT || 4000}`
const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL || 'admin@voxdev.ai'
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || ''

let failures = 0

async function call<T = any>(
  method: string,
  path: string,
  opts: { token?: string; body?: unknown; expect?: number } = {}
): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {})
    },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body)
  })
  const text = await res.text()
  const data = text ? JSON.parse(text) : null
  const expected = opts.expect ?? (method === 'POST' ? [200, 201] : [200])
  const okStatuses = Array.isArray(expected) ? expected : [expected]
  if (!okStatuses.includes(res.status)) {
    failures++
    console.error(`✗ ${method} ${path} → ${res.status} (expected ${okStatuses.join('/')})`, data)
  } else {
    console.log(`✓ ${method} ${path} → ${res.status}`)
  }
  return data as T
}

async function main(): Promise<void> {
  await call('GET', '/health')

  const login = await call('POST', '/api/auth/login', {
    body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD }
  })
  const admin = login.token as string

  await call('POST', '/api/auth/login', { body: { email: ADMIN_EMAIL, password: 'wrong-password' }, expect: 401 })
  await call('GET', '/api/admin/overview', { expect: 401 })

  const email = `smoke-${Date.now()}@voxdev.dev`
  const reg = await call('POST', '/api/auth/register', { body: { email, password: 'smoke-pass-123' } })
  const userToken = reg.token as string
  const userId = reg.user.id as string

  await call('GET', '/api/admin/overview', { token: userToken, expect: 403 })

  const runtime = await call('GET', '/api/config/runtime', { token: userToken })
  console.log(`  plan=${runtime.plan.tier} models=${runtime.models.length} auto=${runtime.autoModel} chatRemaining=${runtime.quota.chat.remaining}`)

  const pre = await call('POST', '/api/usage/preflight', {
    token: userToken,
    body: { featureType: 'CHAT', autoMode: true, providers: ['GROQ'] }
  })
  console.log(`  preflight auto → ${pre.model?.slug}`)

  const proDenied = await call('POST', '/api/usage/preflight', {
    token: userToken,
    body: { featureType: 'CHAT', modelSlug: 'gemini-2.5-pro', providers: ['GEMINI'] }
  })
  console.log(`  FREE asks gemini-2.5-pro → ${proDenied.model?.slug} (fallbackApplied=${proDenied.fallbackApplied})`)

  await call('POST', '/api/usage/report', {
    token: userToken,
    body: { featureType: 'CHAT', modelSlug: pre.model.slug, tokensIn: 1200, tokensOut: 400, latencyMs: 850, status: 'SUCCESS' }
  })

  await call('GET', '/api/admin/overview', { token: admin })
  const users = await call('GET', `/api/admin/users?search=${encodeURIComponent('smoke-')}&pageSize=5`, { token: admin })
  console.log(`  users matching smoke-: ${users.total}`)
  await call('GET', `/api/admin/users/${userId}`, { token: admin })
  await call('PATCH', `/api/admin/users/${userId}`, {
    token: admin,
    body: { planTier: 'PRO', customDailyChatBonus: 25 }
  })
  await call('PATCH', `/api/admin/users/${userId}`, { token: admin, body: {}, expect: 400 })

  // Exhaust nothing — just verify reset moves the window.
  const reset = await call('POST', `/api/admin/users/${userId}/reset-quota`, { token: admin })
  console.log(`  after reset chat used=${reset.quota.chat.used} limit=${reset.quota.chat.limit}`)

  const models = await call('GET', '/api/admin/models', { token: admin })
  const created = await call('POST', '/api/admin/models', {
    token: admin,
    body: {
      slug: `smoke/model-${Date.now()}`,
      displayName: 'Smoke Model',
      provider: 'GROQ',
      fallbackSlug: 'openai/gpt-oss-20b',
      inputCostPer1M: 1,
      outputCostPer1M: 2
    }
  })
  await call('PATCH', `/api/admin/models/${created.id}`, { token: admin, body: { isEnabled: false, minPlan: 'PRO' } })
  const gptOss20 = models.items.find((m: { slug: string }) => m.slug === 'openai/gpt-oss-20b')
  // smoke → gpt-oss-20b already exists, so gpt-oss-20b → smoke would loop.
  await call('PATCH', `/api/admin/models/${gptOss20.id}`, {
    token: admin,
    body: { fallbackSlug: created.slug },
    expect: 400
  })
  await call('PATCH', `/api/admin/models/${created.id}`, { token: admin, body: { fallbackSlug: created.slug }, expect: 400 })
  await call('PATCH', `/api/admin/models/${created.id}`, { token: admin, body: { fallbackSlug: null } })
  await call('PATCH', `/api/admin/models/${gptOss20.id}`, { token: admin, body: { fallbackSlug: created.slug } })
  await call('PATCH', `/api/admin/models/${gptOss20.id}`, { token: admin, body: { fallbackSlug: null } })
  const ids = [created.id, ...models.items.map((m: { id: string }) => m.id)]
  await call('POST', '/api/admin/models/reorder', { token: admin, body: { ids } })
  await call('POST', '/api/admin/models/reorder', { token: admin, body: { ids: models.items.map((m: { id: string }) => m.id) } })
  await call('DELETE', `/api/admin/models/${created.id}`, { token: admin, expect: 204 })

  const plans = await call('GET', '/api/admin/plans', { token: admin })
  const free = plans.items.find((p: { tier: string }) => p.tier === 'FREE')
  await call('PUT', '/api/admin/plans/FREE', {
    token: admin,
    body: {
      dailyChatLimit: free.dailyChatLimit,
      dailyProModelLimit: free.dailyProModelLimit,
      dailyVoiceSecondsLimit: free.dailyVoiceSecondsLimit,
      maxContextChars: free.maxContextChars,
      webSearchEnabled: free.webSearchEnabled
    }
  })
  await call('PUT', '/api/admin/plans/GOLD', { token: admin, body: {}, expect: 400 })

  const voice = await call('GET', '/api/admin/voice', { token: admin })
  await call('PUT', '/api/admin/voice', {
    token: admin,
    body: {
      sttProvider: voice.sttProvider,
      ttsProvider: voice.ttsProvider,
      maxRecordSeconds: voice.maxRecordSeconds,
      vadSilenceMs: voice.vadSilenceMs,
      enabledLanguages: voice.enabledLanguages
    }
  })

  const system = await call('GET', '/api/admin/system', { token: admin })
  await call('PUT', '/api/admin/system', {
    token: admin,
    body: {
      dailySpendCapUsd: system.dailySpendCapUsd,
      circuitBreakerTriggered: system.circuitBreakerTriggered,
      minSupportedIdeVersion: system.minSupportedIdeVersion,
      forceUpdate: system.forceUpdate,
      announcementBanner: system.announcementBanner,
      featureFlags: system.featureFlags
    }
  })
  await call('PUT', '/api/admin/system', { token: admin, body: { minSupportedIdeVersion: 'abc' }, expect: 400 })

  const logs = await call('GET', '/api/admin/logs?status=ERROR,RATE_LIMITED&featureType=CHAT&pageSize=5', { token: admin })
  console.log(`  error/rate-limited CHAT logs: ${logs.total}`)
  await call('GET', '/api/admin/audit?pageSize=5', { token: admin })

  await call('PATCH', `/api/admin/users/${userId}`, { token: admin, body: { status: 'SUSPENDED' } })
  await call('GET', '/api/config/runtime', { token: userToken, expect: 403 })

  console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll smoke checks passed')
  process.exitCode = failures ? 1 : 0
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
