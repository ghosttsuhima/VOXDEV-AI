import type { AiRule } from './types'

export const languageRule: AiRule = {
  id: 'language',
  text: `Match the language of the user's request, and match the script too.

If the request is in English, reply entirely in English.
If the request is in Hindi, reply in Hindi using English letters only (Roman Hindi). Do not use Devanagari.
Example of the required Hindi style: "Purana dev server band hua, yeh expected tha. Naya VOXDEV server chal raha hai, aur summary wale rules usi mein load hain."
Keep product names, file names, and code in their original spelling.`
}
