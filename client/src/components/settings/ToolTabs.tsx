import React, { useEffect, useState } from 'react'
import {
  REQUIRED_DOMAINS,
  sanitizeBranchPrefix,
  type CodebaseStats,
  type DiagnosticResult,
  type GitInfo,
  type RuleFile,
  type UserRule
} from '../../../../shared/appPrefs'
import { DEFAULT_SETTINGS, getSettings, normalizeSettings, setSettings, updateSettings } from '../../lib/appearance'
import { confirmAction, copyText, openExternal, settingsApi, useSettings } from '../../lib/appBehavior'
import { readLocalFile, type TabProps } from './BasicTabs'
import { Button, Icon, IconButton, ListRow, NEEDS_APP, Row, Section, Stepper, TextField, Toggle, ToggleRow, useToast } from './controls'
import { REGISTRY } from './registry'

function openFile(path: string, onOpenFile?: (path: string) => void): void {
  if (onOpenFile) onOpenFile(path)
  else void settingsApi()?.revealPath(path)
}

function repoUrl(remote: string): string {
  const ssh = /^git@([^:]+):(.+)$/.exec(remote)
  const url = ssh ? `https://${ssh[1]}/${ssh[2]}` : remote
  return /^https?:\/\//.test(url) ? url.replace(/\.git$/, '') : ''
}

/* ---------- Source Control ---------- */

export function GitTab({ root }: TabProps): React.ReactElement {
  const s = useSettings()
  const [info, setInfo] = useState<GitInfo | null>(null)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let live = true
    void settingsApi()
      ?.gitInfo(root)
      .then((next) => live && setInfo(next))
    return () => {
      live = false
    }
  }, [root, tick])
  const url = info ? repoUrl(info.remote) : ''
  const status = !settingsApi()
    ? NEEDS_APP
    : !info
      ? 'Checking Git…'
      : !info.installed
        ? 'Git was not found on this computer'
        : info.isRepo
          ? info.root
          : `${info.root} is not a Git repository`
  return (
    <>
      <Section id="repository" action={<IconButton icon="refresh" label="Refresh Git status" onClick={() => setTick(tick + 1)} />}>
        <Row label={info?.isRepo ? info.branch : 'Git'} description={status}>
          {info?.installed && <span className="vs-badge">git {info.version}</span>}
          {info && !info.installed && <Button onClick={() => openExternal('https://git-scm.com/downloads')}>Install Git</Button>}
        </Row>
        {info?.isRepo && (
          <>
            <Row label="Remote" description={info.remote || 'No origin remote configured'}>
              {url && (
                <Button onClick={() => openExternal(url)}>
                  Open <Icon name="external" size={12} />
                </Button>
              )}
            </Row>
            <Row label="Changes" description={info.changes.length ? `${info.changes.length} uncommitted ${info.changes.length === 1 ? 'change' : 'changes'}` : 'Working tree is clean'} />
          </>
        )}
      </Section>
      <Section id="attribution">
        <ToggleRow id="commit-attribution" pref="commitAttribution" />
      </Section>
      <Section id="branches">
        <Row id="branch-prefix" description={s.branchPrefix ? `New branches look like ${s.branchPrefix}fix-login` : undefined}>
          <TextField value={s.branchPrefix} placeholder="e.g. voxdev/" clean={sanitizeBranchPrefix} onCommit={(branchPrefix) => updateSettings({ branchPrefix })} />
        </Row>
        <ToggleRow id="block-force-push" pref="blockForcePush" />
      </Section>
    </>
  )
}

/* ---------- Customize ---------- */

function RuleEditor({ initial, onSave, onCancel }: { initial: string; onSave: (text: string) => void; onCancel: () => void }): React.ReactElement {
  const [text, setText] = useState(initial)
  const save = (): void => {
    if (text.trim()) onSave(text.trim())
  }
  return (
    <div className="vs-block vs-rule-editor">
      <textarea
        className="vs-textarea"
        autoFocus
        rows={4}
        maxLength={4000}
        aria-label="Rule text"
        placeholder="Style request, response language, tone…"
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) save()
          if (event.key === 'Escape') {
            event.stopPropagation()
            onCancel()
          }
        }}
      />
      <div className="vs-inline vs-inline--end">
        <Button onClick={onCancel}>Cancel</Button>
        <Button kind="primary" disabled={!text.trim()} onClick={save}>
          Save
        </Button>
      </div>
    </div>
  )
}

function RuleFileRow({ rule, onOpen }: { rule: RuleFile; onOpen?: () => void }): React.ReactElement {
  const [open, setOpen] = useState(false)
  return (
    <div className="vs-rulefile">
      <div className="vs-rulefile__head">
        <button type="button" className={`vs-collapse vs-grow${open ? ' is-open' : ''}`} aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon name="right" size={12} />
          <span className="vs-ellipsis">{rule.name}</span>
        </button>
        {onOpen && rule.path && (
          <Button kind="ghost" onClick={onOpen}>
            Open
          </Button>
        )}
      </div>
      {open && <pre className="vs-rulefile__body">{rule.text}</pre>}
    </div>
  )
}

export function CustomizeTab({ root, onOpenFile }: TabProps): React.ReactElement {
  const s = useSettings()
  const toast = useToast()
  const [editing, setEditing] = useState<string | null>(null)
  const [project, setProject] = useState<RuleFile[]>([])
  const [builtin, setBuiltin] = useState<RuleFile[]>([])

  useEffect(() => {
    void settingsApi()?.builtinRules().then(setBuiltin)
  }, [])
  useEffect(() => {
    let live = true
    void settingsApi()
      ?.projectRuleFiles(root)
      .then((list) => live && setProject(list))
    return () => {
      live = false
    }
  }, [root, s.projectRules, s.thirdPartyConfigs])

  const save = (rules: UserRule[]): void => updateSettings({ userRules: rules })
  const patch = (id: string, change: Partial<UserRule>): void => save(s.userRules.map((rule) => (rule.id === id ? { ...rule, ...change } : rule)))

  const createProjectRule = async (): Promise<void> => {
    const api = window.electronAPI
    if (!root || !api?.createFile) return
    const path = `${root.replace(/[/\\]+$/, '')}/.voxdevrules`
    if (!(await api.pathExists?.(path))) {
      await api.createFile({ path, content: '# Project rules\n\n- Describe how Agent should work in this project.\n' })
    }
    updateSettings({ projectRules: true })
    toast('Project rules file is ready')
    openFile(path, onOpenFile)
  }

  return (
    <>
      <Section
        id="user-rules"
        description={REGISTRY['user-rules'].description}
        action={
          <Button disabled={s.userRules.length >= 50} onClick={() => setEditing('new')}>
            <Icon name="plus" size={12} /> Add Rule
          </Button>
        }
      >
        {editing === 'new' && (
          <RuleEditor
            initial=""
            onCancel={() => setEditing(null)}
            onSave={(text) => {
              save([{ id: `rule-${Date.now()}`, text, enabled: true }, ...s.userRules])
              setEditing(null)
            }}
          />
        )}
        {!s.userRules.length && editing !== 'new' && <div className="vs-empty">No rules yet. Add rules and preferences for Agent.</div>}
        {s.userRules.map((rule) =>
          editing === rule.id ? (
            <RuleEditor
              key={rule.id}
              initial={rule.text}
              onCancel={() => setEditing(null)}
              onSave={(text) => {
                patch(rule.id, { text })
                setEditing(null)
              }}
            />
          ) : (
            <div key={rule.id} className={`vs-rule${rule.enabled ? '' : ' is-off'}`}>
              <div className="vs-rule__text" onDoubleClick={() => setEditing(rule.id)}>
                {rule.text}
              </div>
              <IconButton icon="edit" label="Edit rule" onClick={() => setEditing(rule.id)} />
              <IconButton
                icon="trash"
                label="Delete rule"
                onClick={async () => {
                  const ok = await confirmAction({
                    id: 'delete-rule',
                    title: 'Delete this rule?',
                    body: rule.text.slice(0, 160),
                    confirmLabel: 'Delete',
                    danger: true
                  })
                  if (ok) save(getSettings().userRules.filter((item) => item.id !== rule.id))
                }}
              />
              <Toggle label="Enable rule" checked={rule.enabled} onChange={(enabled) => patch(rule.id, { enabled })} />
            </div>
          )
        )}
      </Section>

      <Section
        title="Workspace"
        action={root && window.electronAPI?.createFile && <Button onClick={() => void createProjectRule()}>Edit .voxdevrules</Button>}
      >
        <ToggleRow id="project-rules" pref="projectRules" />
        <ToggleRow id="third-party-configs" pref="thirdPartyConfigs" />
        {project.map((rule) => (
          <RuleFileRow key={rule.path} rule={rule} onOpen={() => openFile(rule.path, onOpenFile)} />
        ))}
        {!project.length && <div className="vs-empty">{settingsApi() ? 'No active rule files in this project.' : NEEDS_APP}</div>}
      </Section>

      <Section id="builtin-rules" description={REGISTRY['builtin-rules'].description}>
        {builtin.map((rule) => (
          <RuleFileRow key={rule.name} rule={rule} />
        ))}
        {!builtin.length && <div className="vs-empty">{settingsApi() ? 'Loading…' : NEEDS_APP}</div>}
      </Section>
    </>
  )
}

/* ---------- Browser & Network ---------- */

export function NetworkTab(): React.ReactElement {
  const toast = useToast()
  const [showDomains, setShowDomains] = useState(false)
  const [running, setRunning] = useState(false)
  const [results, setResults] = useState<DiagnosticResult[] | null>(null)

  const run = async (): Promise<void> => {
    const api = settingsApi()
    if (!api) return toast(NEEDS_APP, true)
    setRunning(true)
    try {
      setResults(await api.diagnostics())
    } catch {
      toast('Diagnostics failed to run.', true)
    } finally {
      setRunning(false)
    }
  }
  const passed = results?.filter((item) => item.ok).length ?? 0

  return (
    <>
      <Section id="browser">
        <ToggleRow id="inline-preview" pref="inlinePreview" />
        <ToggleRow id="clickable-links" pref="clickableLinks" />
      </Section>
      <Section id="network">
        <Row
          id="required-domains"
          below={
            showDomains && (
              <div className="vs-table">
                {REQUIRED_DOMAINS.map((item) => (
                  <div key={item.host}>
                    <code>{item.host}</code>
                    <span className="vs-muted">{item.label}</span>
                  </div>
                ))}
              </div>
            )
          }
        >
          <Button
            onClick={async () => {
              const ok = await copyText(REQUIRED_DOMAINS.map((item) => item.host).join('\n'))
              toast(ok ? 'Domains copied' : 'Could not copy domains.', !ok)
            }}
          >
            Copy Domains
          </Button>
          <Button onClick={() => setShowDomains(!showDomains)}>{showDomains ? 'Hide' : 'Show'}</Button>
        </Row>
        <Row
          id="diagnostics"
          description={results && !running ? `${passed} of ${results.length} services reachable` : undefined}
          below={
            results && (
              <div className="vs-table">
                {results.map((item) => (
                  <div key={item.host}>
                    <span className={`vs-dot ${item.ok ? 'is-ok' : 'is-bad'}`} />
                    <span className="vs-grow">{item.label}</span>
                    <span className="vs-muted">{item.detail}</span>
                    <span className="vs-num vs-muted">{item.ms} ms</span>
                  </div>
                ))}
              </div>
            )
          }
        >
          <Button disabled={running} onClick={() => void run()}>
            {running ? 'Running…' : 'Run Diagnostic'}
          </Button>
        </Row>
      </Section>
    </>
  )
}

/* ---------- Code Intelligence ---------- */

function size(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`
}

export function CodeTab({ root, onOpenFile }: TabProps): React.ReactElement {
  const s = useSettings()
  const toast = useToast()
  const [stats, setStats] = useState<CodebaseStats | null>(null)
  const [loading, setLoading] = useState(false)
  const [tick, setTick] = useState(0)
  const ignoreKey = JSON.stringify([s.ignorePatterns, s.respectIgnoreFile, s.hierarchicalIgnore])

  useEffect(() => {
    const api = settingsApi()
    if (!api) return
    let live = true
    setLoading(true)
    api
      .codebaseStats(root)
      .then((next) => live && setStats(next))
      .catch(() => undefined)
      .finally(() => live && setLoading(false))
    return () => {
      live = false
    }
  }, [root, tick, ignoreKey])

  const editIgnore = async (): Promise<void> => {
    const api = settingsApi()
    if (!api) return toast(NEEDS_APP, true)
    const result = await api.createIgnoreFile(root)
    if (!result.ok || !result.path) return toast(result.error || 'Could not create .voxdevignore.', true)
    openFile(result.path, onOpenFile)
  }

  return (
    <>
      <Section id="codebase">
        <Row
          label={stats ? (stats.root.split(/[/\\]/).pop() ?? stats.root) : 'Current folder'}
          description={!settingsApi() ? NEEDS_APP : (stats?.root ?? 'Scanning files…')}
          below={
            stats && (
              <div className="vs-stats">
                <div>
                  <strong>
                    {stats.files.toLocaleString()}
                    {stats.truncated ? '+' : ''}
                  </strong>
                  <span>Files</span>
                </div>
                <div>
                  <strong>{size(stats.bytes)}</strong>
                  <span>Total size</span>
                </div>
                <div>
                  <strong>{stats.ignored.toLocaleString()}</strong>
                  <span>Ignored</span>
                </div>
              </div>
            )
          }
        >
          <Button disabled={loading || !settingsApi()} onClick={() => setTick(tick + 1)}>
            {loading ? 'Scanning…' : 'Rescan'}
          </Button>
        </Row>
        <ToggleRow id="codebase-context" pref="codebaseContext" />
        <Row id="search-limit">
          <Stepper value={s.searchFileLimit} min={50} max={5000} step={50} onChange={(searchFileLimit) => updateSettings({ searchFileLimit })} />
        </Row>
      </Section>
      <Section id="ignore-files" description="Files to exclude from Agent. Use .gitignore syntax.">
        <ListRow id="ignore-patterns" pref="ignorePatterns" placeholder="e.g. *.log, secrets/" />
        <Row id="respect-ignore">
          <Button onClick={() => void editIgnore()}>Edit</Button>
          <Toggle checked={s.respectIgnoreFile} onChange={(respectIgnoreFile) => updateSettings({ respectIgnoreFile })} />
        </Row>
        <ToggleRow id="hierarchical-ignore" pref="hierarchicalIgnore" disabled={!s.respectIgnoreFile} />
      </Section>
    </>
  )
}

/* ---------- Beta ---------- */

export function BetaTab(): React.ReactElement {
  const s = useSettings()
  const toast = useToast()
  const [version, setVersion] = useState('1.0.0')
  useEffect(() => {
    void window.voxdev?.getAppVersion?.().then(setVersion).catch(() => undefined)
  }, [])

  const exportAll = async (): Promise<void> => {
    const json = JSON.stringify({ app: 'voxdev', settings: getSettings() }, null, 2)
    const api = settingsApi()
    if (api) {
      const result = await api.exportSettings(json)
      if (result.ok) toast('Settings exported')
      else if (result.error) toast(result.error, true)
      return
    }
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }))
    link.download = 'voxdev-settings.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }

  const importAll = async (): Promise<void> => {
    const api = settingsApi()
    let json = ''
    if (api) {
      const result = await api.importSettings()
      if (!result.ok) {
        if (result.error) toast(result.error, true)
        return
      }
      json = result.json ?? ''
    } else {
      const file = await readLocalFile('.json')
      if (!file) return
      json = await file.text()
    }
    let data: { app?: string; settings?: unknown } | null = null
    try {
      data = JSON.parse(json)
    } catch {
      data = null
    }
    if (data?.app !== 'voxdev' || !data.settings || typeof data.settings !== 'object') {
      return toast('That file is not a VOXDEV settings export.', true)
    }
    const ok = await confirmAction({
      title: 'Import these settings?',
      body: 'They replace your current settings, including approval rules.',
      confirmLabel: 'Import'
    })
    if (!ok) return
    setSettings(normalizeSettings(data.settings))
    toast('Settings imported')
  }

  return (
    <>
      <Section title="About">
        <Row id="version" label="VOXDEV AI" description={`Version ${version}`}>
          <Button onClick={() => void copyText(`VOXDEV AI ${version}`).then((ok) => ok && toast('Version copied'))}>Copy</Button>
        </Row>
      </Section>
      <Section title="Experimental">
        <Row id="max-rounds">
          <Stepper value={s.maxToolRounds} min={5} max={200} step={5} onChange={(maxToolRounds) => updateSettings({ maxToolRounds })} />
        </Row>
      </Section>
      <Section title="Manage Settings">
        <Row id="export">
          <Button onClick={() => void exportAll()}>Export</Button>
        </Row>
        <Row id="import">
          <Button onClick={() => void importAll()}>Import</Button>
        </Row>
        <Row id="reset-all">
          <Button
            kind="danger"
            onClick={async () => {
              const ok = await confirmAction({
                title: 'Reset all settings?',
                body: 'Every setting, rule, and shortcut goes back to its default. API keys and chats are kept.',
                confirmLabel: 'Reset',
                danger: true
              })
              if (!ok) return
              setSettings({ ...DEFAULT_SETTINGS, agentVoiceName: getSettings().agentVoiceName })
              toast('Settings reset')
            }}
          >
            Reset
          </Button>
        </Row>
      </Section>
    </>
  )
}
