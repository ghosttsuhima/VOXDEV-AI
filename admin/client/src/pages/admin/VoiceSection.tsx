import React, { useEffect, useState } from 'react'
import { adminApi, type LanguageEntry, type VoiceConfig } from './api'
import { Badge, ErrorBox, SectionHeader, Toggle, useAsync, type Notify } from './ui'

const STT: Array<{ value: VoiceConfig['sttProvider']; label: string; supported: boolean }> = [
  { value: 'GROQ_WHISPER', label: 'Groq Whisper (whisper-large-v3-turbo)', supported: true },
  { value: 'DEEPGRAM_NOVA3', label: 'Deepgram Nova-3', supported: false },
  { value: 'LOCAL_WHISPER', label: 'Local Whisper', supported: false }
]

const TTS: Array<{ value: VoiceConfig['ttsProvider']; label: string; supported: boolean }> = [
  { value: 'HEYGEN_TURBO', label: 'HeyGen Voice Turbo (via OpenRouter)', supported: true },
  { value: 'ELEVENLABS_FLASH', label: 'ElevenLabs Flash', supported: false },
  { value: 'SARVAM_AI', label: 'Sarvam AI', supported: false }
]

/** Voices the IDE's HeyGen client accepts (electron/ai/tts.ts). */
const HEYGEN_VOICES = ['nadine', 'tabitha', 'bram', 'gareth', 'noelle', 'meredith', 'sabrina', 'lucian', 'weston', 'vincent']

export const VoiceSection: React.FC<{ notify: Notify }> = ({ notify }) => {
  const { data, error, reload, setData } = useAsync(() => adminApi.get<VoiceConfig>('/voice'), [])
  const [draft, setDraft] = useState<VoiceConfig | null>(null)
  const [busy, setBusy] = useState(false)
  const [newLang, setNewLang] = useState<LanguageEntry>({ code: '', name: '', defaultVoiceId: 'nadine', enabled: true })

  useEffect(() => setDraft(data), [data])
  if (!draft) return <section><SectionHeader title="Voice" /><ErrorBox message={error} onRetry={() => void reload()} /></section>

  const dirty = JSON.stringify(draft) !== JSON.stringify(data)
  const setLang = (i: number, patch: Partial<LanguageEntry>): void =>
    setDraft({ ...draft, enabledLanguages: draft.enabledLanguages.map((l, j) => (j === i ? { ...l, ...patch } : l)) })

  const save = async (): Promise<void> => {
    setBusy(true)
    try {
      const saved = await adminApi.put<VoiceConfig>('/voice', {
        sttProvider: draft.sttProvider,
        ttsProvider: draft.ttsProvider,
        maxRecordSeconds: Number(draft.maxRecordSeconds),
        vadSilenceMs: Number(draft.vadSilenceMs),
        enabledLanguages: draft.enabledLanguages,
        sttCostPerMinuteUsd: Number(draft.sttCostPerMinuteUsd),
        ttsCostPerMinuteUsd: Number(draft.ttsCostPerMinuteUsd)
      })
      setData(saved)
      notify('ok', 'Voice settings saved')
    } catch (e) {
      notify('bad', e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const sttUnsupported = !STT.find((s) => s.value === draft.sttProvider)?.supported
  const ttsUnsupported = !TTS.find((s) => s.value === draft.ttsProvider)?.supported

  return (
    <section>
      <SectionHeader
        title="Voice"
        subtitle="Speech-to-text, text-to-speech, guardrails and per-language voices."
        actions={
          <>
            <button type="button" className="adm-btn adm-btn--ghost" disabled={!dirty || busy} onClick={() => setDraft(data)}>
              Discard
            </button>
            <button type="button" className="adm-btn adm-btn--primary" disabled={!dirty || busy} onClick={() => void save()}>
              {busy ? 'Saving…' : 'Save changes'}
            </button>
          </>
        }
      />
      <ErrorBox message={error} />

      <div className="adm-grid-2">
        <div className="adm-card">
          <h3>Providers</h3>
          <label className="adm-stack-field">
            <span>Speech-to-text</span>
            <select value={draft.sttProvider} onChange={(e) => setDraft({ ...draft, sttProvider: e.target.value as VoiceConfig['sttProvider'] })}>
              {STT.map((s) => (
                <option key={s.value} value={s.value}>{s.label}{s.supported ? '' : ' — not in IDE yet'}</option>
              ))}
            </select>
            {sttUnsupported && <small className="adm-warn-text">Current IDE builds keep using Groq/OpenRouter Whisper.</small>}
          </label>
          <label className="adm-stack-field">
            <span>Text-to-speech</span>
            <select value={draft.ttsProvider} onChange={(e) => setDraft({ ...draft, ttsProvider: e.target.value as VoiceConfig['ttsProvider'] })}>
              {TTS.map((s) => (
                <option key={s.value} value={s.value}>{s.label}{s.supported ? '' : ' — not in IDE yet'}</option>
              ))}
            </select>
            {ttsUnsupported && <small className="adm-warn-text">Current IDE builds keep using HeyGen Voice Turbo.</small>}
          </label>
        </div>
        <div className="adm-card">
          <h3>Guardrails & cost</h3>
          <label className="adm-stack-field">
            <span>Max recording (seconds)</span>
            <input type="number" min={3} max={600} value={draft.maxRecordSeconds} onChange={(e) => setDraft({ ...draft, maxRecordSeconds: Number(e.target.value) })} />
            <small>The IDE auto-stops dictation at this length.</small>
          </label>
          <label className="adm-stack-field">
            <span>VAD silence (ms)</span>
            <input type="number" min={200} max={10000} step={100} value={draft.vadSilenceMs} onChange={(e) => setDraft({ ...draft, vadSilenceMs: Number(e.target.value) })} />
          </label>
          <div className="adm-inline-form adm-inline-form--plain">
            <label>
              STT $/min
              <input type="number" min={0} step="0.0001" value={draft.sttCostPerMinuteUsd} onChange={(e) => setDraft({ ...draft, sttCostPerMinuteUsd: Number(e.target.value) })} />
            </label>
            <label>
              TTS $/min
              <input type="number" min={0} step="0.001" value={draft.ttsCostPerMinuteUsd} onChange={(e) => setDraft({ ...draft, ttsCostPerMinuteUsd: Number(e.target.value) })} />
            </label>
          </div>
        </div>
      </div>

      <div className="adm-card adm-card--flush">
        <h3 className="adm-card__title-pad">Languages</h3>
        <table className="adm-table">
          <thead>
            <tr>
              <th>Enabled</th>
              <th>Language</th>
              <th>Code</th>
              <th>Default voice</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {draft.enabledLanguages.map((l, i) => (
              <tr key={`${l.code}-${i}`} className={l.enabled ? '' : 'is-dim'}>
                <td><Toggle checked={l.enabled} onChange={(v) => setLang(i, { enabled: v })} label={`Enable ${l.name}`} /></td>
                <td><input value={l.name} onChange={(e) => setLang(i, { name: e.target.value })} /></td>
                <td>
                  <span className="mono">{l.code}</span>
                  {l.code.length > 2 && <> <Badge tone="warn">auto-detect STT</Badge></>}
                </td>
                <td>
                  <select value={l.defaultVoiceId} onChange={(e) => setLang(i, { defaultVoiceId: e.target.value })}>
                    {[...new Set([l.defaultVoiceId, ...HEYGEN_VOICES])].map((v) => (
                      <option key={v} value={v}>{v}</option>
                    ))}
                  </select>
                </td>
                <td>
                  <button
                    type="button"
                    className="adm-btn adm-btn--ghost adm-btn--danger"
                    onClick={() => setDraft({ ...draft, enabledLanguages: draft.enabledLanguages.filter((_, j) => j !== i) })}
                  >
                    Remove
                  </button>
                </td>
              </tr>
            ))}
            <tr>
              <td />
              <td><input placeholder="Marathi" value={newLang.name} onChange={(e) => setNewLang({ ...newLang, name: e.target.value })} /></td>
              <td><input placeholder="mr" className="adm-code-input" value={newLang.code} onChange={(e) => setNewLang({ ...newLang, code: e.target.value.trim().toLowerCase() })} /></td>
              <td>
                <select value={newLang.defaultVoiceId} onChange={(e) => setNewLang({ ...newLang, defaultVoiceId: e.target.value })}>
                  {HEYGEN_VOICES.map((v) => (
                    <option key={v} value={v}>{v}</option>
                  ))}
                </select>
              </td>
              <td>
                <button
                  type="button"
                  className="adm-btn"
                  disabled={!newLang.code || !newLang.name || draft.enabledLanguages.some((l) => l.code === newLang.code)}
                  onClick={() => {
                    setDraft({ ...draft, enabledLanguages: [...draft.enabledLanguages, newLang] })
                    setNewLang({ code: '', name: '', defaultVoiceId: 'nadine', enabled: true })
                  }}
                >
                  Add
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  )
}
