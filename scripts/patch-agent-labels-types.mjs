import { readFileSync, writeFileSync } from 'fs'

function patchPreload(src) {
  const snapExtra = `    hasOpenRouterKey: boolean
    agentLabels: { groq: string; google: string; openrouter: string }`

  // Snapshot-shaped returns (aiSettingsGet / register / setProvider / setModel)
  src = src.replaceAll(
    `    hasGoogleKey: boolean
    hasOpenRouterKey: boolean
  }> => ipcRenderer.invoke('ai-settings:get')`,
    `    hasGoogleKey: boolean
${snapExtra}
  }> => ipcRenderer.invoke('ai-settings:get')`
  )
  src = src.replaceAll(
    `    hasGoogleKey: boolean
    hasOpenRouterKey: boolean
  }> => ipcRenderer.invoke('ai-settings:register-project', payload)`,
    `    hasGoogleKey: boolean
${snapExtra}
  }> => ipcRenderer.invoke('ai-settings:register-project', payload)`
  )
  src = src.replaceAll(
    `    hasGoogleKey: boolean
    hasOpenRouterKey: boolean
  }> => ipcRenderer.invoke('ai-settings:set-provider', payload)`,
    `    hasGoogleKey: boolean
${snapExtra}
  }> => ipcRenderer.invoke('ai-settings:set-provider', payload)`
  )
  src = src.replaceAll(
    `    hasGoogleKey: boolean
    hasOpenRouterKey: boolean
  }> => ipcRenderer.invoke('ai-settings:set-model', payload)`,
    `    hasGoogleKey: boolean
${snapExtra}
  }> => ipcRenderer.invoke('ai-settings:set-model', payload)`
  )

  src = src.replace(
    `  aiSettingsSetKey: (payload: {
    key: string
    provider?: 'groq' | 'google' | 'openrouter'
  }): Promise<{
    ok: boolean
    hasApiKey?: boolean
    hasGroqKey?: boolean
    hasGoogleKey?: boolean
    hasOpenRouterKey?: boolean
    provider?: 'groq' | 'google' | 'openrouter'
    error?: string
  }> => ipcRenderer.invoke('ai-settings:set-key', payload),`,
    `  aiSettingsSetKey: (payload: {
    key: string
    provider?: 'groq' | 'google' | 'openrouter'
    agentLabel?: string
  }): Promise<{
    ok: boolean
    hasApiKey?: boolean
    hasGroqKey?: boolean
    hasGoogleKey?: boolean
    hasOpenRouterKey?: boolean
    provider?: 'groq' | 'google' | 'openrouter'
    agentLabels?: { groq: string; google: string; openrouter: string }
    error?: string
  }> => ipcRenderer.invoke('ai-settings:set-key', payload),`
  )

  src = src.replace(
    `  aiSettingsClearKey: (payload?: {
    provider?: 'groq' | 'google' | 'openrouter'
  }): Promise<{
    ok: boolean
    hasGroqKey?: boolean
    hasGoogleKey?: boolean
    hasOpenRouterKey?: boolean
    error?: string
  }> => ipcRenderer.invoke('ai-settings:clear-key', payload),`,
    `  aiSettingsClearKey: (payload?: {
    provider?: 'groq' | 'google' | 'openrouter'
  }): Promise<{
    ok: boolean
    hasGroqKey?: boolean
    hasGoogleKey?: boolean
    hasOpenRouterKey?: boolean
    agentLabels?: { groq: string; google: string; openrouter: string }
    error?: string
  }> => ipcRenderer.invoke('ai-settings:clear-key', payload),`
  )

  return src
}

function patchDts(src) {
  const snapExtra = `    hasOpenRouterKey: boolean
    agentLabels: { groq: string; google: string; openrouter: string }`

  src = src.replaceAll(
    `    hasGoogleKey: boolean
    hasOpenRouterKey: boolean
  }>
  aiSettingsRegisterProject?:`,
    `    hasGoogleKey: boolean
${snapExtra}
  }>
  aiSettingsRegisterProject?:`
  )
  src = src.replaceAll(
    `    hasGoogleKey: boolean
    hasOpenRouterKey: boolean
  }>
  aiSettingsSetProvider?:`,
    `    hasGoogleKey: boolean
${snapExtra}
  }>
  aiSettingsSetProvider?:`
  )
  src = src.replaceAll(
    `    hasGoogleKey: boolean
    hasOpenRouterKey: boolean
  }>
  aiSettingsSetKey?:`,
    `    hasGoogleKey: boolean
${snapExtra}
  }>
  aiSettingsSetKey?:`
  )
  src = src.replaceAll(
    `    hasGoogleKey: boolean
    hasOpenRouterKey: boolean
  }>
  aiListModels?:`,
    `    hasGoogleKey: boolean
${snapExtra}
  }>
  aiListModels?:`
  )

  src = src.replace(
    `  aiSettingsSetKey?: (payload: {
    key: string
    provider?: 'groq' | 'google' | 'openrouter'
  }) => Promise<{
    ok: boolean
    hasApiKey?: boolean
    hasGroqKey?: boolean
    hasGoogleKey?: boolean
    hasOpenRouterKey?: boolean
    provider?: 'groq' | 'google' | 'openrouter'
    error?: string
  }>`,
    `  aiSettingsSetKey?: (payload: {
    key: string
    provider?: 'groq' | 'google' | 'openrouter'
    agentLabel?: string
  }) => Promise<{
    ok: boolean
    hasApiKey?: boolean
    hasGroqKey?: boolean
    hasGoogleKey?: boolean
    hasOpenRouterKey?: boolean
    provider?: 'groq' | 'google' | 'openrouter'
    agentLabels?: { groq: string; google: string; openrouter: string }
    error?: string
  }>`
  )

  src = src.replace(
    `  aiSettingsClearKey?: (payload?: {
    provider?: 'groq' | 'google' | 'openrouter'
  }) => Promise<{
    ok: boolean
    hasGroqKey?: boolean
    hasGoogleKey?: boolean
    hasOpenRouterKey?: boolean
    error?: string
  }>`,
    `  aiSettingsClearKey?: (payload?: {
    provider?: 'groq' | 'google' | 'openrouter'
  }) => Promise<{
    ok: boolean
    hasGroqKey?: boolean
    hasGoogleKey?: boolean
    hasOpenRouterKey?: boolean
    agentLabels?: { groq: string; google: string; openrouter: string }
    error?: string
  }>`
  )

  return src
}

{
  const file = 'electron/preload.ts'
  const next = patchPreload(readFileSync(file, 'utf8'))
  writeFileSync(file, next)
  console.log('patched', file)
}
{
  const file = 'src/renderer/src/types/electron.d.ts'
  const next = patchDts(readFileSync(file, 'utf8'))
  writeFileSync(file, next)
  console.log('patched', file)
}
