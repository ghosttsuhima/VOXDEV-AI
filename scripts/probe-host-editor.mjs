import http from 'node:http'
import { writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

function getJson(url) {
  return new Promise((resolve, reject) => {
    http
      .get(url, (res) => {
        let body = ''
        res.setEncoding('utf8')
        res.on('data', (c) => (body += c))
        res.on('end', () => resolve(JSON.parse(body)))
      })
      .on('error', reject)
  })
}

const list = await getJson('http://127.0.0.1:9222/json/list')
const page = list.find((t) => t.type === 'page' && /view=ide/i.test(t.url || '') && t.webSocketDebuggerUrl)
console.log('page', page && page.url)
if (!page) process.exit(1)

const ws = new WebSocket(page.webSocketDebuggerUrl)
await new Promise((resolve, reject) => {
  ws.addEventListener('open', resolve, { once: true })
  ws.addEventListener('error', reject, { once: true })
})
let id = 1
async function send(method, params = {}, timeoutMs = 10000) {
  const mid = id++
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout ' + method)), timeoutMs)
    const onmsg = async (ev) => {
      const text = typeof ev.data === 'string' ? ev.data : String(ev.data)
      const msg = JSON.parse(text)
      if (msg.id !== mid) return
      clearTimeout(timer)
      ws.removeEventListener('message', onmsg)
      if (msg.error) reject(new Error(JSON.stringify(msg.error)))
      else resolve(msg.result)
    }
    ws.addEventListener('message', onmsg)
    ws.send(JSON.stringify({ id: mid, method, params }))
  })
}

await send('Runtime.enable')
await send('Page.enable')
const snap = await send('Runtime.evaluate', {
  returnByValue: true,
  expression: `({
    ready: document.querySelector('.iwp-workbench-embed')?.getAttribute('data-content-ready'),
    banner: document.querySelector('.iwp-workbench-open-banner')?.textContent || '',
    status: document.querySelector('.iwp-workbench-status')?.textContent || '',
    tabs: Array.from(document.querySelectorAll('.iwp-tab, .iwp-editor-tabs button, [class*=\"tab\"]')).map((n) => (n.textContent||'').trim()).filter(Boolean).slice(0, 12),
    webview: !!document.querySelector('webview, .iwp-workbench-webview-host webview, .iwp-workbench-frame')
  })`
})
console.log('host', snap?.result?.value)
const shot = await send('Page.captureScreenshot', { format: 'png' })
mkdirSync(join(process.cwd(), 'artifacts'), { recursive: true })
const out = join(process.cwd(), 'artifacts', 'editor-host-probe.png')
writeFileSync(out, Buffer.from(shot.data, 'base64'))
console.log('screenshot', out)
ws.close()
