/** Keep voice transcripts in Hindi Devanagari or English. Never leave Urdu/Arabic script. */

const ARABIC_SCRIPT = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/

const URDU_TO_HINDI: Record<string, string> = {
  ا: 'अ',
  آ: 'आ',
  أ: 'अ',
  إ: 'इ',
  ب: 'ब',
  پ: 'प',
  ت: 'त',
  ٹ: 'ट',
  ث: 'स',
  ج: 'ज',
  چ: 'च',
  ح: 'ह',
  خ: 'ख',
  د: 'द',
  ڈ: 'ड',
  ذ: 'ज',
  ر: 'र',
  ڑ: 'ड़',
  ز: 'ज',
  ژ: 'झ',
  س: 'स',
  ش: 'श',
  ص: 'स',
  ض: 'ज',
  ط: 'त',
  ظ: 'ज',
  ع: 'अ',
  غ: 'ग',
  ف: 'फ',
  ق: 'क',
  ک: 'क',
  ك: 'क',
  گ: 'ग',
  ل: 'ल',
  م: 'म',
  ن: 'न',
  ں: 'ं',
  و: 'व',
  ہ: 'ह',
  ة: 'ह',
  ھ: 'ह',
  ء: '',
  ی: 'य',
  ي: 'य',
  ے: 'े',
  ؤ: 'ओ',
  ئ: 'ई',
  '٫': '.',
  '،': ',',
  '؟': '?',
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9'
}

const PHRASES: Array<[string, string]> = [
  ['مجھے', 'मुझे'],
  ['ایک', 'एक'],
  ['جاوہ', 'जावा'],
  ['جاوا', 'जावा'],
  ['میں', 'में'],
  ['کوڈ', 'कोड'],
  ['لکھے', 'लिख'],
  ['لکھ', 'लिख'],
  ['دو', 'दो'],
  ['ہے', 'है'],
  ['ہیں', 'हैं'],
  ['کا', 'का'],
  ['کی', 'की'],
  ['کے', 'के'],
  ['اور', 'और'],
  ['یہ', 'यह'],
  ['وہ', 'वह'],
  ['کیا', 'क्या'],
  ['نہیں', 'नहीं'],
  ['ہاں', 'हाँ']
]

export function containsArabicScript(text: string): boolean {
  return ARABIC_SCRIPT.test(text)
}

export function urduToHindi(text: string): string {
  let out = text
  for (const [urdu, hindi] of PHRASES) {
    out = out.split(urdu).join(hindi)
  }
  let mapped = ''
  for (const ch of out) {
    mapped += URDU_TO_HINDI[ch] ?? ch
  }
  return mapped.replace(/\s+/g, ' ').trim()
}

export function preferHindiOrEnglish(text: string): string {
  const trimmed = text.trim()
  if (!trimmed || !containsArabicScript(trimmed)) return trimmed
  const converted = urduToHindi(trimmed)
  return containsArabicScript(converted) ? converted.replace(ARABIC_SCRIPT, '') : converted
}
