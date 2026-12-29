/**
 * Speaks a reply one sentence at a time.
 * The next sentence's audio is requested while the current sentence plays.
 * interrupt() drops leftover audio so a wake word cannot hear the old reply.
 */

type SpeakResult = { ok: boolean; error?: string; stopped?: boolean; providerLabel?: string }

const CODE_NOTE = 'I have updated the code in your editor.'

function cleanForSpeech(raw: string): string {
  const withoutCode = raw
    .replace(/```[\s\S]*?```/g, ` ${CODE_NOTE} `)
    .replace(/```[\s\S]*$/g, ` ${CODE_NOTE} `)
  return withoutCode
    .replace(/[#*`_]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function sentencesOf(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((part) => part.trim())
    .filter(Boolean)
}

class VoiceStreamQueue {
  private queue: Promise<Blob | null>[] = []
  private isPlaying = false
  private activeAudio: HTMLAudioElement | null = null
  private textBuffer = ''
  private insideCodeBlock = false
  private generationId = 0
  private voiceId: string | undefined
  private waiters: Array<() => void> = []
  private lastError = ''
  private playedAny = false
  private cancelPlay: (() => void) | null = null

  interrupt(): void {
    this.generationId += 1
    this.queue = []
    this.textBuffer = ''
    this.insideCodeBlock = false
    this.isPlaying = false
    this.playedAny = false
    this.cancelPlay?.()
    this.cancelPlay = null
    if (this.activeAudio) {
      this.activeAudio.pause()
      this.activeAudio.currentTime = 0
      this.activeAudio = null
    }
    this.release()
  }

  pushToken(token: string): void {
    this.textBuffer += token
    if (this.textBuffer.includes('```')) {
      const parts = this.textBuffer.split('```')
      if (!this.insideCodeBlock) {
        this.enqueueText(parts[0] || '')
        this.enqueueText(CODE_NOTE)
        this.insideCodeBlock = true
      } else {
        this.insideCodeBlock = false
      }
      this.textBuffer = parts[parts.length - 1] || ''
      return
    }
    if (this.insideCodeBlock) return
    const sentenceRegex = /([^.!?\n]+[.!?\n]+)(\s+)/g
    let match: RegExpExecArray | null
    let lastIndex = 0
    while ((match = sentenceRegex.exec(this.textBuffer)) !== null) {
      const sentence = match[1]?.trim()
      if (sentence) this.enqueueText(sentence)
      lastIndex = sentenceRegex.lastIndex
    }
    if (lastIndex > 0) this.textBuffer = this.textBuffer.slice(lastIndex)
  }

  flush(): void {
    if (!this.insideCodeBlock && this.textBuffer.trim()) this.enqueueText(this.textBuffer.trim())
    this.textBuffer = ''
    this.insideCodeBlock = false
  }

  /** Full reply. Sentences download together and play in order. */
  speakText(rawText: string, voiceId?: string): Promise<SpeakResult> {
    this.interrupt()
    const generation = this.generationId
    this.voiceId = voiceId
    this.lastError = ''
    const clean = cleanForSpeech(rawText)
    if (!clean) return Promise.resolve({ ok: false, error: 'Empty reply' })
    for (const sentence of sentencesOf(clean)) this.enqueueText(sentence)
    if (this.queue.length === 0) {
      return Promise.resolve({ ok: false, error: this.lastError || 'Nothing to speak' })
    }
    return new Promise((resolve) => {
      this.waiters.push(() => {
        if (generation !== this.generationId) {
          resolve({ ok: true, stopped: true, providerLabel: 'ElevenLabs' })
          return
        }
        if (!this.playedAny && this.lastError) {
          resolve({ ok: false, error: this.lastError })
          return
        }
        resolve({ ok: true, stopped: false, providerLabel: 'ElevenLabs' })
      })
    })
  }

  private release(): void {
    const pending = this.waiters.splice(0)
    for (const done of pending) done()
  }

  private enqueueText(rawSentence: string): void {
    const cleanText = rawSentence.replace(/[#*`_]/g, ' ').replace(/\s+/g, ' ').trim()
    if (!cleanText) return
    const currentGen = this.generationId
    const voiceId = this.voiceId
    if (!window.electronAPI?.speakWithElevenLabs) {
      this.lastError = 'ElevenLabs voice bridge is unavailable. Restart the app.'
      return
    }
    const audioBlobPromise = window.electronAPI
      .speakWithElevenLabs({ text: cleanText, voiceId })
      .then((buffer) => {
        if (currentGen !== this.generationId) return null
        const bytes = new Uint8Array(buffer.byteLength)
        bytes.set(buffer)
        return new Blob([bytes], { type: 'audio/mpeg' })
      })
      .catch((error: unknown) => {
        if (currentGen === this.generationId) {
          this.lastError = error instanceof Error ? error.message : String(error)
        }
        return null
      })
    this.queue.push(audioBlobPromise)
    void this.processQueue(currentGen)
  }

  private async processQueue(currentGen: number): Promise<void> {
    if (this.isPlaying || this.queue.length === 0) return
    this.isPlaying = true
    while (this.queue.length > 0) {
      if (currentGen !== this.generationId) break
      const nextBlobPromise = this.queue.shift()
      if (!nextBlobPromise) continue
      const blob = await nextBlobPromise
      if (!blob || currentGen !== this.generationId) continue
      await this.playBlob(blob, currentGen)
      if (currentGen === this.generationId) this.playedAny = true
    }
    if (currentGen === this.generationId) {
      this.isPlaying = false
      this.release()
    }
  }

  private playBlob(blob: Blob, currentGen: number): Promise<void> {
    return new Promise((resolve) => {
      if (currentGen !== this.generationId) {
        resolve()
        return
      }
      const url = URL.createObjectURL(blob)
      const audio = new Audio(url)
      this.activeAudio = audio
      let settled = false
      const cleanup = (): void => {
        if (settled) return
        settled = true
        if (this.cancelPlay === cleanup) this.cancelPlay = null
        URL.revokeObjectURL(url)
        if (this.activeAudio === audio) this.activeAudio = null
        resolve()
      }
      this.cancelPlay = cleanup
      audio.onended = cleanup
      audio.onerror = cleanup
      void audio.play().catch(cleanup)
    })
  }
}

export const voiceQueue = new VoiceStreamQueue()
