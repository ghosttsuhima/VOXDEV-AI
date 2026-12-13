export interface LoginCredentials {
  email: string
  password: string
  rememberMe: boolean
}

export interface LoginResponse {
  success: boolean
  user?: {
    id: string
    name: string
    email: string
  }
  error?: string
}

export interface ElectronAPI {
  login: (credentials: LoginCredentials) => Promise<LoginResponse>
  oauthLogin: (provider: 'github' | 'google') => Promise<LoginResponse>
  continueOffline: () => Promise<void>
  windowMinimize?: () => void
  windowMaximize?: () => void
  windowClose?: () => void
  openIdeWindow?: (payload: { folderName: string; folderPath: string }) => Promise<{ success: boolean }>
}

export interface VoxdevAPI {
  getAppVersion: () => Promise<string>
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI
    voxdev?: VoxdevAPI
  }
}

export {}
