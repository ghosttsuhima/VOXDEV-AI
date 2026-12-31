export type SettingsTab =
  | 'general'
  | 'appearance'
  | 'plan-usage'
  | 'chat'
  | 'models'
  | 'voice'
  | 'git-prs'
  | 'customize'
  | 'browser'
  | 'indexing'
  | 'beta'
  | 'editor'
  | 'shortcuts'

export const TABS: { id: SettingsTab; label: string; group: number; icon: string; hidden?: boolean }[] = [
  { id: 'general', label: 'General', group: 0, icon: 'gear' },
  { id: 'appearance', label: 'Appearance', group: 0, icon: 'palette' },
  { id: 'plan-usage', label: 'Plan & Usage', group: 1, icon: 'chart' },
  { id: 'chat', label: 'Agents', group: 1, icon: 'agent' },
  { id: 'models', label: 'Models', group: 1, icon: 'cube' },
  { id: 'voice', label: 'Voice', group: 1, icon: 'mic' },
  { id: 'git-prs', label: 'Source Control', group: 2, icon: 'branch' },
  { id: 'customize', label: 'Customize', group: 2, icon: 'sliders' },
  { id: 'browser', label: 'Browser & Network', group: 2, icon: 'globe' },
  { id: 'indexing', label: 'Code Intelligence', group: 2, icon: 'code' },
  { id: 'beta', label: 'Beta', group: 2, icon: 'flask' },
  { id: 'editor', label: 'Editor Settings', group: 3, icon: 'code', hidden: true },
  { id: 'shortcuts', label: 'Keyboard Shortcuts', group: 3, icon: 'keyboard', hidden: true }
]

export function isTab(value: unknown): value is SettingsTab {
  return TABS.some((tab) => tab.id === value)
}

export function tabLabel(id: SettingsTab): string {
  return TABS.find((tab) => tab.id === id)?.label ?? 'Settings'
}

type Entry = { tab: SettingsTab; id: string; label: string; description: string; aliases: string }

const ENTRIES: Entry[] = []
function add(tab: SettingsTab, id: string, label: string, description = '', aliases = ''): void {
  ENTRIES.push({ tab, id, label, description, aliases })
}

add('general', 'account', 'Account', 'Manage your account', 'sign out log out profile user')
add('general', 'preferences', 'Preferences')
add('general', 'editor-settings', 'Editor Settings', 'Configure font, formatting, minimap and more')
add('general', 'keyboard-shortcuts', 'Keyboard Shortcuts', 'Configure keyboard shortcuts', 'keybindings hotkeys')
add('general', 'import-vscode', 'Import Settings from VS Code', 'Import editor settings from VS Code', 'vscode migrate')
add('general', 'reset-dialogs', 'Reset “Don’t Ask Again” Dialogs', 'See warnings and tips that you’ve hidden', "don't ask again confirm")
add('general', 'layout', 'Layout')
add('general', 'conversation-density', 'Conversation Density', 'Choose how much detail Agent tool calls show in the conversation', 'tool calls terminal shell compact grouped')
add('general', 'status-bar', 'Status Bar', 'Show status bar at the bottom of the window')
add('general', 'review-controls', 'Review Control Location', 'Show review controls above or below the change')
add('general', 'startup', 'Startup')
add('general', 'tips', 'Tips', 'Show rotating tips on the empty screen', 'rotating tips new chat empty screen')
add('general', 'window-restoration', 'Window Restoration', 'Controls which windows VOXDEV restores on startup', 'startup launch open agents window')
add('general', 'notifications', 'Notifications')
add('general', 'system-notifications', 'System Notifications', 'Show system notifications when Agent completes or needs attention', 'alerts')
add('general', 'warning-notifications', 'Warning Notifications', 'Show notifications for less urgent issues', 'warnings')
add('general', 'tray-icon', 'System Tray Icon', 'Show VOXDEV in the system tray', 'tray background')
add('general', 'completion-sound', 'Completion Sound', 'Play a sound when Agent finishes responding', 'chime audio')

add('appearance', 'follow-system', 'Follow System Color Scheme', 'Match the active theme to your OS dark/light setting', 'system theme dark mode light mode')
add('appearance', 'theme', 'Theme', 'Choose which theme to use', 'dark mode light mode high contrast color theme')
add('appearance', 'follow-high-contrast', 'Follow System High Contrast', 'Switch to a high contrast theme when your OS is in a high contrast mode', 'accessibility contrast')
add('appearance', 'colors', 'Colors')
add('appearance', 'hue', 'Hue', 'Choose a tint color', 'tint custom color background')
add('appearance', 'intensity', 'Intensity', 'Control how strongly the tint is applied', 'tint custom strength')
add('appearance', 'accent', 'Accent Color', 'Color for highlights and active controls when tint is off', 'color')
add('appearance', 'reduce-transparency', 'Reduce Transparency', 'Replace translucent surfaces with opaque backgrounds', 'transparency vibrancy opaque accessibility')
add('appearance', 'agent-conversations', 'Agent Conversations')
add('appearance', 'tool-call-density', 'Tool Call Density', 'Adjust how much detail is shown for tool calls', 'conversation density terminal shell compact grouped')
add('appearance', 'chat-width', 'Chat Width', 'Set the maximum width of Agent conversations', 'max width wide narrow full-width full width')
add('appearance', 'code-word-wrap', 'Code Block Word Wrap', 'Wrap long lines in Agent conversation code blocks', 'wrap text')
add('appearance', 'themed-diffs', 'Themed Diff Backgrounds', 'Use themed background colors for inline code diffs', 'diff background')
add('appearance', 'typography', 'Typography')
add('appearance', 'ui-font-size', 'UI Font Size', 'Font size for the VOXDEV user interface', 'window scale zoom ui scale')
add('appearance', 'code-font-size', 'Code Font Size', 'Font size for code editors and diffs', 'editor font diff font code scale')
add('appearance', 'ui-font-family', 'UI Font Family', 'Override the VOXDEV user interface typeface', 'typeface sans serif')
add('appearance', 'code-font-family', 'Code Font Family', 'Override the font for code editors and diffs', 'monospace editor font')
add('appearance', 'motion', 'Motion')
add('appearance', 'reduce-motion', 'Reduce Motion', 'Minimize interface animations', 'animation accessibility')
add('appearance', 'fun', 'Fun')
add('appearance', 'confetti', 'Give the Agent a Confetti Cannon', 'Celebrate with confetti when Agent finishes building a project', 'celebration party')
add('appearance', 'privacy', 'Privacy')
add('appearance', 'hide-email', 'Hide Email Address', 'Partially mask your email address in the VOXDEV user interface', 'mask')

add('plan-usage', 'current-plan', 'Current Plan', 'Your plan and this month’s usage', 'billing subscription requests')
add('plan-usage', 'monthly-limit', 'Monthly Limit', 'Set a fixed number of requests per month or keep usage unlimited', 'spend limit hard limit spending')
add('plan-usage', 'usage-by-model', 'Usage by Model', 'Requests sent to each model this month', 'stats')
add('plan-usage', 'reset-usage', 'Reset Usage', 'Clear this month’s usage counts on this device')

add('chat', 'conversation', 'Conversation')
add('chat', 'default-mode', 'Default Mode', 'Mode for new conversations', 'plan debug ask multitask')
add('chat', 'usage-summary', 'Usage Summary', 'When to show the usage summary at the bottom of the chat pane')
add('chat', 'text-size', 'Text Size', 'Adjust the conversation text size', 'chat font size')
add('chat', 'queue-messages', 'Queue Messages', 'Adjust the default behavior of sending a message while Agent is running', 'stop and send interrupt')
add('chat', 'ctrl-enter', 'Submit with Ctrl + Enter', 'When enabled, Ctrl + Enter submits chat and Enter inserts a newline', 'send key')
add('chat', 'worked-time', 'Worked Time', 'Show how long Agent worked on each reply', 'duration')
add('chat', 'response-actions', 'Response Actions', 'Show copy, retry, and feedback buttons under replies')
add('chat', 'context-tools', 'Context and Tools')
add('chat', 'web-search', 'Web Search Tool', 'Allow Agent to search the web for relevant information', 'internet google serper')
add('chat', 'web-fetch', 'Web Fetch Tool', 'Allow Agent to fetch content from URLs', 'url internet')
add('chat', 'fetch-allowlist', 'Fetch Domain Allowlist', 'Domains Agent can fetch without asking. Leave empty to allow all domains', 'domains')
add('chat', 'third-party-configs', 'Include Third-Party Configs', 'Automatically import agent configs from other tools, such as AGENTS.md, CLAUDE.md, and .cursor/rules', 'claude cursor windsurf rules plugins skills')
add('chat', 'execution-approvals', 'Execution and Approvals', '', 'auto-run permissions sandbox')
add('chat', 'run-mode', 'Run Mode', 'Choose how Agents run tools like command execution and file writes', 'auto-run yolo sandbox approval')
add('chat', 'command-allowlist', 'Command Allowlist', 'Commands that Agent can run automatically', 'whitelist auto-run')
add('chat', 'command-denylist', 'Command Denylist', 'Commands that Agent can never run', 'blocklist blacklist')
add('chat', 'file-deletion-protection', 'File-Deletion Protection', 'Prevent Agent from deleting files automatically', 'delete remove')
add('chat', 'external-file-protection', 'External-File Protection', 'Prevent Agent from creating or modifying files outside of the workspace automatically')
add('chat', 'read-access', 'Read Access', 'Control whether agents can read files outside the workspace', 'read boundary')
add('chat', 'read-allowlist', 'Read Allowlist', 'File paths and glob patterns agents can read outside the workspace', 'path allowlist')
add('chat', 'terminal-editing', 'Terminal and Editing')
add('chat', 'auto-apply', 'Auto-Apply Edits', 'Apply file edits from Agent without waiting for review', 'accept changes')
add('chat', 'auto-format', 'Auto Format on Agent Finish', 'Automatically format files when Agent finishes', 'prettier whitespace')
add('chat', 'command-timeout', 'Command Timeout', 'Minutes before a running Agent command is stopped')

add('models', 'models', 'Models', 'Choose which models appear in the model picker', 'llm ai add model')
add('models', 'task-models', 'Task Models')
add('models', 'coding-model', 'Coding Model', 'Model Auto uses for coding tasks')
add('models', 'model-fallback', 'Automatic Model Fallback', 'Switch to another model when one fails or hits its limit', 'retry switch')
add('models', 'api-keys', 'API Keys', 'Use your own keys for Groq, Google, OpenRouter, and Serper', 'byok token gemini secret')

add('voice', 'voice-chat', 'Voice chat', 'Talk with your agents out loud. Turn this off to hide voice chat everywhere you use VOXDEV.', 'disable voice microphone')
add('voice', 'wake-word', 'Wake Word', 'Say “Voxdev” to start listening hands-free', 'hey voxdev hotword')
add('voice', 'agent-voice', 'Agent Voice', 'Default voice for voice chats', 'voice picker elevenlabs tts')
add('voice', 'speed', 'Speed', 'How quickly the voice speaks in voice chats', 'voice speed speech rate')
add('voice', 'language', 'Language', 'Language used in voice chats', 'voice language hindi')
add('voice', 'submit-keywords', 'Submit Keywords', 'Words that send your prompt while you dictate. Leave empty to send after every pause', 'voice submit keywords dictation')
add('voice', 'feedback-sounds', 'Voice Feedback Sounds', 'Play a sound when Agent starts listening', 'cue beep')
add('voice', 'voice-key', 'ElevenLabs API Key', 'Optional key for voice. VOXDEV uses the key in .env when this is empty', 'tts')

add('git-prs', 'repository', 'Repository', 'Git status of the current folder', 'git remote')
add('git-prs', 'attribution', 'Attribution')
add('git-prs', 'commit-attribution', 'Commit Attribution', 'Mark Agent commits as “Made with VOXDEV”', 'trailer co-author')
add('git-prs', 'branches', 'Branches')
add('git-prs', 'branch-prefix', 'Branch Prefix', 'Prefix for new branches Agent creates', 'git')
add('git-prs', 'block-force-push', 'Block Force Push', 'Prevent Agent from force pushing to a remote', 'git push safety')

add('customize', 'user-rules', 'User Rules', 'Instructions Agent follows in every conversation', 'custom instructions memories')
add('customize', 'project-rules', 'Project Rules', 'Follow .voxdevrules and files in .voxdev/rules', 'workspace rules')
add('customize', 'builtin-rules', 'Built-in Rules', 'Rules that ship with VOXDEV')

add('browser', 'browser', 'Browser')
add('browser', 'inline-preview', 'Open Previews in Chat', 'Show project previews inside the conversation instead of only linking to your browser', 'webview iframe')
add('browser', 'clickable-links', 'Open Links from Chat', 'Make links in conversations clickable and open them in your default browser', 'url hyperlink')
add('browser', 'network', 'Network')
add('browser', 'required-domains', 'Required Domains', 'Domains required for VOXDEV', 'firewall allowlist')
add('browser', 'diagnostics', 'Network Diagnostics', 'Check connectivity to all VOXDEV services', 'connection ping proxy')

add('indexing', 'codebase', 'Codebase', 'Files Agent can see in the current folder', 'index indexing')
add('indexing', 'codebase-context', 'Codebase Context', 'Attach relevant code from the codebase to your questions', 'indexing context')
add('indexing', 'search-limit', 'Search File Limit', 'Maximum files Agent scans in one search', 'grep')
add('indexing', 'ignore-files', 'Ignore Files')
add('indexing', 'ignore-patterns', 'Global Ignore List', 'Files to exclude from Agent in every project', 'exclude glob')
add('indexing', 'respect-ignore', 'Ignore Files in .voxdevignore', 'Files to exclude from Agent in this project', 'cursorignore')
add('indexing', 'hierarchical-ignore', 'Hierarchical .voxdevignore', 'Apply .voxdevignore files found in subdirectories', 'cursor ignore')

add('beta', 'version', 'Version', 'The version of VOXDEV you are running', 'about update')
add('beta', 'max-rounds', 'Max Tool Calls', 'Maximum tool rounds Agent can take in one turn', 'limit steps')
add('beta', 'export', 'Export Settings', 'Save your settings to a JSON file', 'backup')
add('beta', 'import', 'Import Settings', 'Load settings from a JSON file', 'restore')
add('beta', 'reset-all', 'Reset All Settings', 'Restore every setting to its default value', 'defaults factory')

add('editor', 'auto-save', 'Auto Save', 'Save files automatically after a short delay', 'files.autoSave')
add('editor', 'editor-font-size', 'Font Size', 'Font size in pixels for the editor', 'editor.fontSize')
add('editor', 'tab-size', 'Tab Size', 'Number of spaces a tab equals', 'editor.tabSize indent')
add('editor', 'editor-wrap', 'Word Wrap', 'Wrap long lines in the editor', 'editor.wordWrap')
add('editor', 'minimap', 'Minimap', 'Show the minimap beside the editor', 'editor.minimap')
add('editor', 'line-numbers', 'Line Numbers', 'Control the display of line numbers', 'editor.lineNumbers')
add('editor', 'cursor-style', 'Cursor Style', 'Control the cursor style', 'editor.cursorStyle caret')
add('editor', 'whitespace', 'Render Whitespace', 'Control rendering of whitespace characters', 'editor.renderWhitespace')
add('editor', 'sticky-scroll', 'Sticky Scroll', 'Show nested scopes at the top of the editor', 'editor.stickyScroll')
add('editor', 'format-on-save', 'Format on Save', 'Format a file when you save it', 'editor.formatOnSave')

export const REGISTRY: Record<string, Entry> = Object.fromEntries(ENTRIES.map((entry) => [entry.id, entry]))

export type SearchHit = { tab: SettingsTab; id: string; label: string; score: number }

function fuzzy(needle: string, hay: string): boolean {
  let at = 0
  for (const ch of hay) if (ch === needle[at]) at++
  return at === needle.length
}

export function searchSettings(query: string): SearchHit[] {
  const needle = query.trim().toLowerCase()
  if (!needle) return []
  const words = needle.split(/\s+/)
  const hits: SearchHit[] = []
  for (const tab of TABS) {
    if (!tab.hidden && tab.label.toLowerCase().startsWith(needle)) {
      hits.push({ tab: tab.id, id: '', label: tab.label, score: 120 })
    }
  }
  for (const entry of ENTRIES) {
    const label = entry.label.toLowerCase()
    const aliases = entry.aliases.toLowerCase()
    const all = `${label} ${aliases} ${entry.description.toLowerCase()} ${tabLabel(entry.tab).toLowerCase()}`
    let score = 0
    if (label === needle) score = 110
    else if (label.startsWith(needle)) score = 100
    else if (label.includes(` ${needle}`)) score = 85
    else if (label.includes(needle)) score = 70
    else if (words.every((word) => label.includes(word))) score = 60
    else if (aliases.includes(needle)) score = 50
    else if (words.every((word) => all.includes(word))) score = 30
    else if (needle.length >= 4 && fuzzy(needle.replace(/\s/g, ''), label)) score = 10
    if (score) hits.push({ tab: entry.tab, id: entry.id, label: entry.label, score: entry.description ? score : score - 5 })
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, 12)
}
