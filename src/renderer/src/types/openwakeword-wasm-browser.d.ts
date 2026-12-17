declare module 'openwakeword-wasm-browser' {
  export interface WakeWordEngineOptions {
    keywords?: string[]
    modelFiles?: Record<string, string>
    baseAssetUrl?: string
    ortWasmPath?: string
    frameSize?: number
    sampleRate?: number
    vadHangoverFrames?: number
    detectionThreshold?: number
    cooldownMs?: number
    executionProviders?: string[]
    embeddingWindowSize?: number
    debug?: boolean
  }

  export interface WakeWordDetectPayload {
    keyword: string
    score: number
    at: number
  }

  export class WakeWordEngine {
    constructor(options?: WakeWordEngineOptions)
    on(event: 'detect', handler: (payload: WakeWordDetectPayload) => void): () => void
    on(event: 'ready' | 'speech-start' | 'speech-end', handler: () => void): () => void
    on(event: 'error', handler: (error: unknown) => void): () => void
    on(event: string, handler: (payload?: unknown) => void): () => void
    off(event: string, handler: (payload?: unknown) => void): void
    load(): Promise<void>
    start(options?: { deviceId?: string; gain?: number }): Promise<void>
    stop(): Promise<void>
    setGain(value: number): void
    setActiveKeywords(keywords: string[]): void
    runWav(arrayBuffer: ArrayBuffer): Promise<number>
  }

  export const MODEL_FILE_MAP: Record<string, string>
  export default WakeWordEngine
}
