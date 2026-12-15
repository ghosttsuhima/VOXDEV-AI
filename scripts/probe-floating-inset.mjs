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
  async function send(method, params = {}, timeoutMs = 30000) {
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

const targets = await getJson('http://127.0.0.1:9222/json/list')
const wb = targets.find(
  (t) =>
    t.webSocketDebuggerUrl &&
    /127\.0\.0\.1(?::\d+)?\//i.test(t.url || '') &&
    !/localhost:5173/i.test(t.url || '') &&
    !/devtools/i.test(t.url || '')
)
const guest = connectCdp(wb.webSocketDebuggerUrl)
await guest.ready
await guest.send('Runtime.enable')
const r = await guest.send('Runtime.evaluate', {
  awaitPromise: true,
  returnByValue: true,
  expression: `(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const info = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const st = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return {
        sel,
        cls: (el.className || '').toString().slice(0, 100),
        w: Math.round(r.width),
        h: Math.round(r.height),
        l: Math.round(r.left),
        styleW: el.style.width,
        styleH: el.style.height,
        pad: st.padding,
        margin: st.margin,
        position: st.position,
        inset: [st.top, st.right, st.bottom, st.left].join(' ')
      };
    };
    const before = {
      part: info('.part.editor'),
      content: info('.part.editor > .content'),
      group: info('.editor-group-container'),
      container: info('.editor-container'),
      instance: info('.editor-instance'),
      monaco: info('.monaco-editor')
    };

    // Force editor-container to group width and ask for resize
    const group = document.querySelector('.editor-group-container');
    const container = document.querySelector('.editor-container');
    const gw = Math.round(group.getBoundingClientRect().width);
    const gh = Math.round(group.getBoundingClientRect().height - (document.querySelector('.editor-group-container > .title')?.getBoundingClientRect().height || 35));
    container.style.setProperty('width', gw + 'px', 'important');
    container.style.setProperty('height', gh + 'px', 'important');
    const monaco = document.querySelector('.monaco-editor');
    monaco?.style.setProperty('width', gw + 'px', 'important');
    monaco?.style.setProperty('height', gh + 'px', 'important');
    const guard = document.querySelector('.overflow-guard');
    guard?.style.setProperty('width', gw + 'px', 'important');
    guard?.style.setProperty('height', gh + 'px', 'important');
    const margin = document.querySelector('.monaco-editor .margin');
    const mw = margin ? Math.round(margin.getBoundingClientRect().width) || 64 : 64;
    const scrollable = document.querySelector('.editor-scrollable');
    scrollable?.style.setProperty('width', (gw - mw) + 'px', 'important');
    scrollable?.style.setProperty('height', gh + 'px', 'important');
    document.querySelectorAll('.monaco-editor .scrollbar.vertical, .decorationsOverviewRuler').forEach((bar) => {
      if (!(bar instanceof HTMLElement)) return;
      const bw = Math.round(bar.getBoundingClientRect().width) || 12;
      bar.style.setProperty('left', (gw - bw) + 'px', 'important');
      bar.style.setProperty('right', '0px', 'important');
      bar.style.setProperty('height', gh + 'px', 'important');
    });
    window.dispatchEvent(new Event('resize'));
    await sleep(200);

    const vs = document.querySelector('.monaco-editor .scrollbar.vertical')?.getBoundingClientRect();
    return {
      vw: innerWidth,
      before,
      after: {
        container: info('.editor-container'),
        monaco: info('.monaco-editor'),
        vscroll: vs && { l: Math.round(vs.left), r: Math.round(vs.right), rightGap: Math.round(innerWidth - vs.right) },
        lines: Array.from(document.querySelectorAll('.view-line')).map(n => n.textContent||'').join('\\n').slice(0,60)
      }
    };
  })()`
})
console.log(JSON.stringify(r.result.value, null, 2))
guest.ws.close()
