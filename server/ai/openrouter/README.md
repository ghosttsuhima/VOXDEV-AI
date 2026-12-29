# OpenRouter provider

Dedicated OpenRouter chat backend for VOXDEV-AI (Meta / muse-ember and other OR models).

- API: `POST https://openrouter.ai/api/v1/chat/completions` (OpenAI-compatible)
- Default model: `openrouter/free` (live free router). `meta/muse-ember-1.1:free` is withdrawn and the paid slug needs credits.
- Keys: encrypted `openrouter.key` (`sk-or-…` prefix). Saving on the wrong tab auto-rebinds by fingerprint.
- Composer Agents list includes **OpenRouter** alongside Groq and Google.
- Ask path never sends OpenRouter/Groq keys to Gemini.

Do not hardcode API keys.
