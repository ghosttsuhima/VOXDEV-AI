import http from 'node:http'

function getJson(url) {
  return new Promise((resolve, reject) => {
    http
      .get(url, (res) => {
        let body = ''
        res.setEncoding('utf8')
        res.on('data', (c) => (body += c))
        res.on('end', () => {
          try {
            resolve(JSON.parse(body))
          } catch (err) {
            reject(err)
          }
        })
      })
      .on('error', reject)
  })
}

async function rawData(data) {
  if (typeof data === 'string') return data
  if (Buffer.isBuffer(data)) return data.toString('utf8')
  if (typeof data?.text === 'function') return await data.text()
  return String(data)
}

function connectCdp(wsUrl) {
  const ws = new WebSocket(wsUrl)
  let nextId = 1
  const pending = new Map()
  const ready = new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true })
    ws.addEventListener('error', reject, { once: true })
  })
  ws.addEventListener('message', async (event) => {
    const text = await rawData(event.data)
    let msg
    try {
      msg = JSON.parse(text)
    } catch {
      return
    }
    if (msg.id != null && pending.has(msg.id)) {
      const { resolve, reject, timer } = pending.get(msg.id)
      pending.delete(msg.id)
      clearTimeout(timer)
      if (msg.error) reject(new Error(JSON.stringify(msg.error)))
      else resolve(msg.result)
    }
  })
  async function send(method, params = {}, timeoutMs = 15000) {
    await ready
    const id = nextId++
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id)
        reject(new Error(`CDP timeout ${method}`))
      }, timeoutMs)
      pending.set(id, { resolve, reject, timer })
      ws.send(JSON.stringify({ id, method, params }))
    })
  }
  return { ws, send, ready }
}

async function evalGuest(cdp, expression, awaitPromise = false) {
  const r = await cdp.send('Runtime.evaluate', {
    returnByValue: true,
    awaitPromise,
    expression
  })
  return r?.result?.value
}

const list = await getJson('http://127.0.0.1:9222/json/list')
const wb = list.find(
  (t) => t.webSocketDebuggerUrl && /127\.0\.0\.1/i.test(t.url || '') && /folder=/i.test(t.url || '')
)
const cdp = connectCdp(wb.webSocketDebuggerUrl)
await cdp.ready
await cdp.send('Runtime.enable')

const rows = await evalGuest(
  cdp,
  `Array.from(document.querySelectorAll('.monaco-list-row')).map((r) => ({
    label: (r.getAttribute('aria-label') || r.textContent || '').trim(),
    display: getComputedStyle(r).display,
    visibility: getComputedStyle(r).visibility,
    pe: getComputedStyle(r).pointerEvents,
    w: Math.round(r.getBoundingClientRect().width)
  }))`
)
console.log('rows', rows)

// Try opening README without relocating sidebar — just click the row
const click = await evalGuest(
  cdp,
  `(() => {
    const row = Array.from(document.querySelectorAll('.monaco-list-row')).find((r) =>
      (r.getAttribute('aria-label') || r.textContent || '').trim() === 'README.md'
    );
    if (!row) return { ok: false };
    row.scrollIntoView();
    row.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window, buttons: 1 }));
    row.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window, buttons: 1 }));
    row.click();
    row.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, view: window }));
    return { ok: true };
  })()`
)
console.log('click', click)
await new Promise((r) => setTimeout(r, 800))
const afterClick = await evalGuest(
  cdp,
  `({
    tabs: Array.from(document.querySelectorAll('.tab')).map((t) => (t.textContent || '').trim()),
    active: (document.querySelector('.tab.active')?.textContent || '').trim(),
    lines: Array.from(document.querySelectorAll('.view-line')).map((n) => n.textContent || '').join('\\n').slice(0, 160),
    title: document.title,
    body: (document.body?.innerText || '').slice(0, 220)
  })`
)
console.log('afterClick', afterClick)

// If still not open, use quick open with short waits
if (!/README/i.test(afterClick?.active || '')) {
  const qo = await evalGuest(
    cdp,
    `(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const fire = (opts) => document.dispatchEvent(new KeyboardEvent('keydown', Object.assign({ bubbles: true, cancelable: true, composed: true }, opts)));
      fire({ key: 'p', code: 'KeyP', ctrlKey: true, keyCode: 80, which: 80 });
      let input = null;
      for (let i = 0; i < 20; i++) {
        await sleep(50);
        input = document.querySelector('.quick-input-widget input, .monaco-inputbox input, .quick-input-box input');
        if (input instanceof HTMLInputElement) break;
      }
      if (!(input instanceof HTMLInputElement)) return { ok: false, reason: 'no-input' };
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
      setter?.call(input, 'README.md');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.focus();
      await sleep(150);
      const picks = Array.from(document.querySelectorAll('.quick-input-list .monaco-list-row, .quick-input-widget .monaco-list-row'));
      const labels = picks.map((p) => (p.getAttribute('aria-label') || p.textContent || '').trim()).slice(0, 8);
      const pick = picks.find((p) => /README\\.md/i.test(p.getAttribute('aria-label') || p.textContent || '')) || picks[0];
      if (pick) pick.click();
      else fire({ key: 'Enter', code: 'Enter', keyCode: 13, which: 13 });
      await sleep(400);
      fire({ key: 'Escape', code: 'Escape', keyCode: 27, which: 27 });
      return {
        ok: true,
        labels,
        tabs: Array.from(document.querySelectorAll('.tab')).map((t) => (t.textContent || '').trim()),
        active: (document.querySelector('.tab.active')?.textContent || '').trim(),
        lines: Array.from(document.querySelectorAll('.view-line')).map((n) => n.textContent || '').join('\\n').slice(0, 160),
        body: (document.body?.innerText || '').slice(0, 220)
      };
    })()`,
    true
  )
  console.log('quickOpen', qo)
}

cdp.ws.close()
