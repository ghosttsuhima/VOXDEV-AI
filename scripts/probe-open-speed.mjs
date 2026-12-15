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
  async function send(method, params = {}, timeoutMs = 20000) {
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

const list = await getJson('http://127.0.0.1:9222/json/list')
const wb = list.find(
  (t) =>
    t.webSocketDebuggerUrl &&
    /127\.0\.0\.1/i.test(t.url || '') &&
    /folder=/i.test(t.url || '')
)
if (!wb) {
  console.error('no guest')
  process.exit(1)
}
const cdp = connectCdp(wb.webSocketDebuggerUrl)
await cdp.ready
await cdp.send('Runtime.enable')

const rows = await cdp.send('Runtime.evaluate', {
  returnByValue: true,
  expression: `(() => {
    const labelOf = (el) => (el.getAttribute('aria-label') || el.textContent || '').trim();
    const list = Array.from(document.querySelectorAll('.monaco-list-row')).map((r) => labelOf(r)).slice(0, 40);
    const tabs = Array.from(document.querySelectorAll('.tab')).map((t) => (t.textContent || '').trim());
    const sidebar = !!document.querySelector('.part.sidebar');
    return { list, tabs, sidebar, active: (document.querySelector('.tab.active')?.textContent || '').trim() };
  })()`
})
console.log('rows', JSON.stringify(rows?.result?.value, null, 2))

const qo = await cdp.send('Runtime.evaluate', {
  returnByValue: true,
  awaitPromise: true,
  expression: `(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const fire = (opts) => document.dispatchEvent(new KeyboardEvent('keydown', Object.assign({ bubbles: true, cancelable: true, composed: true }, opts)));
    const snap = () => ({
      tabs: Array.from(document.querySelectorAll('.tab')).map((t) => (t.textContent || '').trim()),
      active: (document.querySelector('.tab.active')?.textContent || '').trim(),
      lines: Array.from(document.querySelectorAll('.view-line')).map((n) => n.textContent || '').join('\\n').slice(0, 100),
      title: document.title
    });
    const t0 = performance.now();
    fire({ key: 'p', code: 'KeyP', ctrlKey: true, keyCode: 80, which: 80 });
    let input = null;
    for (let i = 0; i < 25; i++) {
      await sleep(40);
      input = document.querySelector('.quick-input-widget input, .monaco-inputbox input, .quick-input-box input');
      if (input instanceof HTMLInputElement) break;
    }
    if (!(input instanceof HTMLInputElement)) {
      return { ok: false, reason: 'no-input', ms: Math.round(performance.now() - t0), snap: snap() };
    }
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
    setter?.call(input, 'README.md');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.focus();
    await sleep(100);
    const picks = Array.from(document.querySelectorAll('.quick-input-list .monaco-list-row, .quick-input-widget .monaco-list-row'));
    const pickLabels = picks.map((p) => (p.getAttribute('aria-label') || p.textContent || '').trim()).slice(0, 10);
    const pick = picks.find((row) => /README\\.md/i.test(row.getAttribute('aria-label') || row.textContent || '')) || picks[0];
    if (pick) pick.click();
    else fire({ key: 'Enter', code: 'Enter', keyCode: 13, which: 13 });
    let snapAfter = snap();
    for (let i = 0; i < 30; i++) {
      await sleep(50);
      snapAfter = snap();
      if (/README\\.md/i.test(snapAfter.active) || /README\\.md/i.test(snapAfter.tabs.join(' '))) break;
    }
    fire({ key: 'Escape', code: 'Escape', keyCode: 27, which: 27 });
    return {
      ok: /README\\.md/i.test(snapAfter.active) || /README\\.md/i.test(snapAfter.tabs.join(' ')),
      ms: Math.round(performance.now() - t0),
      pickLabels,
      snap: snapAfter
    };
  })()`
})
console.log('quickOpen README', JSON.stringify(qo?.result?.value, null, 2))

const tab = await cdp.send('Runtime.evaluate', {
  returnByValue: true,
  awaitPromise: true,
  expression: `(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const snap = () => ({
      tabs: Array.from(document.querySelectorAll('.tab')).map((t) => (t.textContent || '').trim()),
      active: (document.querySelector('.tab.active')?.textContent || '').trim(),
      lines: Array.from(document.querySelectorAll('.view-line')).map((n) => n.textContent || '').join('\\n').slice(0, 100)
    });
    const t0 = performance.now();
    const tabs = Array.from(document.querySelectorAll('.tab'));
    const indexTab = tabs.find((t) => /index\\.js/i.test(t.textContent || ''));
    if (!indexTab) return { ok: false, reason: 'no-index-tab', snap: snap() };
    indexTab.click();
    let s = snap();
    for (let i = 0; i < 20; i++) {
      await sleep(30);
      s = snap();
      if (/index\\.js/i.test(s.active)) break;
    }
    return { ok: /index\\.js/i.test(s.active), ms: Math.round(performance.now() - t0), snap: s };
  })()`
})
console.log('tab click index.js', JSON.stringify(tab?.result?.value, null, 2))

cdp.ws.close()
