export function ideBootstrapHtml(folderName: string, folderPath: string): string {
  const folder = JSON.stringify(folderName)
  const path = JSON.stringify(folderPath)
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'" />
<title>VOXDEV AI — Starting VS Code workbench</title>
<style>
:root{color-scheme:dark;--bg:#0f1115;--fg:#e8e8e8;--muted:#9aa0a6;--accent:#3b82f6;--panel:#171a21;--line:#2a2f3a}
*{box-sizing:border-box}html,body{margin:0;height:100%;font-family:"Segoe UI",system-ui,sans-serif;background:radial-gradient(1200px 600px at 20% -10%,#1a2740 0%,var(--bg) 55%);color:var(--fg)}
.wrap{min-height:100%;display:grid;place-items:center;padding:24px}
.card{width:min(520px,100%);background:color-mix(in srgb,var(--panel) 92%,transparent);border:1px solid var(--line);border-radius:14px;padding:28px 26px;box-shadow:0 18px 50px rgba(0,0,0,.35)}
h1{margin:0 0 8px;font-size:18px;font-weight:600}p{margin:0 0 18px;color:var(--muted);font-size:13px;line-height:1.5}
.bar{height:8px;background:#222833;border-radius:999px;overflow:hidden;margin-bottom:10px}
.fill{height:100%;width:8%;background:linear-gradient(90deg,#2563eb,#60a5fa);transition:width .25s ease}
.status{font-size:12px;color:var(--muted);min-height:1.4em}
.error{margin-top:14px;padding:10px 12px;border-radius:8px;background:#2a1518;border:1px solid #5c2a32;color:#ffb4b4;font-size:12px;white-space:pre-wrap;display:none}
.actions{margin-top:16px;display:none;gap:8px}
button{appearance:none;border:1px solid var(--line);background:#222833;color:var(--fg);border-radius:8px;padding:8px 12px;font-size:12px;cursor:pointer}
button.primary{background:var(--accent);border-color:#2563eb}
</style>
</head>
<body>
<div class="wrap"><div class="card">
<h1>Starting full VS Code workbench</h1>
<p>VOXDEV embeds <strong>code-server</strong> (VS Code OSS) locally for real extensions, Run/Debug, terminal, and editor. First launch may download the portable runtime (~200&nbsp;MB).</p>
<div class="bar"><div class="fill" id="fill"></div></div>
<div class="status" id="status">Checking runtime…</div>
<div class="error" id="error"></div>
<div class="actions" id="actions">
<button class="primary" id="retry">Retry</button>
<button id="fallback">Open classic IDE shell</button>
</div>
</div></div>
<script>
const fill=document.getElementById('fill'),status=document.getElementById('status'),errorEl=document.getElementById('error'),actions=document.getElementById('actions');
const folderName=${folder},folderPath=${path};
function setProgress(pct,text){fill.style.width=Math.max(4,Math.min(100,pct))+'%';if(text)status.textContent=text}
window.voxIdeBootstrap={
  onProgress(payload){
    const phase=payload.phase,percent=payload.percent??0;
    if(phase==='checking')setProgress(8,'Checking code-server runtime…');
    else if(phase==='downloading')setProgress(10+percent*0.7,'Downloading portable code-server… '+percent+'%');
    else if(phase==='extracting')setProgress(85,'Extracting workbench…');
    else if(phase==='starting')setProgress(92,'Starting VS Code server…');
    else if(phase==='ready')setProgress(100,'Opening workbench…');
  },
  onError(message){errorEl.style.display='block';errorEl.textContent=message;actions.style.display='flex';status.textContent='Workbench failed to start'}
};
document.getElementById('retry').onclick=()=>{errorEl.style.display='none';actions.style.display='none';setProgress(8,'Retrying…');window.electronAPI&&window.electronAPI.retryCodeServer&&window.electronAPI.retryCodeServer({folderName,folderPath})};
document.getElementById('fallback').onclick=()=>{window.electronAPI&&window.electronAPI.openClassicIde&&window.electronAPI.openClassicIde({folderName,folderPath})};
</script>
</body></html>`
}
