import { session } from 'electron'

/**
 * Parent page + code-server both ship CSPs that block embedding
 * http://127.0.0.1:<port> in an iframe (ERR_BLOCKED_BY_CSP → blank center).
 * Strip framing killers from every response in this app session.
 */
export function installFrameAllowPolicy(): void {
  const sess = session.defaultSession
  sess.webRequest.onHeadersReceived((details, callback) => {
    const responseHeaders: Record<string, string[]> = {}
    for (const [key, value] of Object.entries(details.responseHeaders ?? {})) {
      const lower = key.toLowerCase()
      if (lower === 'x-frame-options') continue
      if (lower === 'content-security-policy' || lower === 'content-security-policy-report-only') {
        const rewritten = (Array.isArray(value) ? value : [String(value)]).map((raw) =>
          raw
            .replace(/frame-ancestors[^;]*;?/gi, 'frame-ancestors *;')
            .replace(/default-src[^;]*;?/gi, (match) =>
              /frame-src/i.test(raw) ? match : `${match.replace(/;?\s*$/, '')}; frame-src *; child-src *;`
            )
        )
        // For local code-server / Vite, prefer dropping CSP entirely so the guest can boot.
        if (/127\.0\.0\.1|localhost/i.test(details.url)) {
          continue
        }
        responseHeaders[key] = rewritten
        continue
      }
      responseHeaders[key] = Array.isArray(value) ? value : [String(value)]
    }
    callback({ responseHeaders })
  })
}
