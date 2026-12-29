const DEVANAGARI: Record<string, string> = {
  अ: 'a',
  आ: 'aa',
  इ: 'i',
  ई: 'ee',
  उ: 'u',
  ऊ: 'oo',
  ऋ: 'ri',
  ए: 'e',
  ऐ: 'ai',
  ओ: 'o',
  औ: 'au',
  क: 'k',
  ख: 'kh',
  ग: 'g',
  घ: 'gh',
  ङ: 'n',
  च: 'ch',
  छ: 'chh',
  ज: 'j',
  झ: 'jh',
  ञ: 'n',
  ट: 't',
  ठ: 'th',
  ड: 'd',
  ढ: 'dh',
  ण: 'n',
  त: 't',
  थ: 'th',
  द: 'd',
  ध: 'dh',
  न: 'n',
  प: 'p',
  फ: 'ph',
  ब: 'b',
  भ: 'bh',
  म: 'm',
  य: 'y',
  र: 'r',
  ल: 'l',
  व: 'v',
  श: 'sh',
  ष: 'sh',
  स: 's',
  ह: 'h',
  क्ष: 'ksh',
  त्र: 'tr',
  ज्ञ: 'gy',
  ड़: 'd',
  ढ़: 'dh',
  फ़: 'f',
  ज़: 'z',
  'ा': 'aa',
  'ि': 'i',
  'ी': 'ee',
  'ु': 'u',
  'ू': 'oo',
  'ृ': 'ri',
  'े': 'e',
  'ै': 'ai',
  'ो': 'o',
  'ौ': 'au',
  'ं': 'n',
  'ँ': 'n',
  'ः': 'h',
  '्': ''
}

const BENGALI: Record<string, string> = {
  অ: 'a',
  আ: 'aa',
  ই: 'i',
  ঈ: 'ee',
  উ: 'u',
  ঊ: 'oo',
  এ: 'e',
  ঐ: 'ai',
  ও: 'o',
  ঔ: 'au',
  ক: 'k',
  খ: 'kh',
  গ: 'g',
  ঘ: 'gh',
  চ: 'ch',
  ছ: 'chh',
  জ: 'j',
  ঝ: 'jh',
  ট: 't',
  ঠ: 'th',
  ড: 'd',
  ঢ: 'dh',
  ত: 't',
  থ: 'th',
  দ: 'd',
  ধ: 'dh',
  ন: 'n',
  প: 'p',
  ফ: 'ph',
  ব: 'b',
  ভ: 'bh',
  ম: 'm',
  য: 'j',
  র: 'r',
  ল: 'l',
  শ: 'sh',
  ষ: 'sh',
  স: 's',
  হ: 'h',
  য়: 'y',
  'া': 'aa',
  'ি': 'i',
  'ী': 'ee',
  'ু': 'u',
  'ূ': 'oo',
  'ে': 'e',
  'ৈ': 'ai',
  'ো': 'o',
  'ৌ': 'au',
  '্': '',
  'ং': 'ng',
  'ঃ': 'h',
  'ঁ': 'n'
}

function mapScript(text: string, table: Record<string, string>, virama: string): string {
  let out = ''
  for (let i = 0; i < text.length; i++) {
    const pair = text.slice(i, i + 2)
    if (table[pair]) {
      out += table[pair]
      i += 1
      continue
    }
    const ch = text[i]
    if (table[ch] !== undefined) {
      const mapped = table[ch]
      const next = text[i + 1]
      const isConsonant = mapped.length > 0 && !'aeiou'.includes(mapped[0] || '')
      out += mapped
      if (isConsonant && next && table[next] === undefined && next !== virama && /[A-Za-z\u0900-\u097F\u0980-\u09FF]/.test(next) === false) {
        /* keep inherent vowel only before another Indic letter handled below */
      }
      if (isConsonant && next && (table[next] !== undefined || /[\u0900-\u097F\u0980-\u09FF]/.test(next))) {
        const nextMapped = table[next]
        if (next !== virama && nextMapped !== undefined && !'aeiou'.includes((nextMapped[0] || ''))) {
          out += 'a'
        } else if (next !== virama && nextMapped === undefined) {
          out += 'a'
        }
      } else if (isConsonant && (!next || /\s|[.,!?]/.test(next))) {
        /* drop trailing inherent vowel at word end */
      } else if (isConsonant) {
        out += 'a'
      }
      continue
    }
    out += ch
  }
  return out
}

/** Keep spoken transcripts in Roman Hindi or English. */
export function romanizeSpeechText(text: string): string {
  const cleaned = text
    .replace(/[()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!cleaned) return ''
  const hindi = mapScript(cleaned, DEVANAGARI, '्')
  const mixed = mapScript(hindi, BENGALI, '্')
  return mixed.replace(/\s+/g, ' ').trim()
}

export function speechLanguageCode(text: string): 'hi' | 'en' {
  if (/[\u0900-\u097F\u0980-\u09FF]/.test(text)) return 'hi'
  if (/\b(hai|hain|kya|nahi|nahin|mujhe|karo|bolo|theek|acha|accha|kaise|kyun|kyu|mera|meri|aap|tum|yeh|woh|kholo|band)\b/i.test(text)) {
    return 'hi'
  }
  return 'en'
}
