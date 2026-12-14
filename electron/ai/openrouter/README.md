# OpenRouter provider

Dedicated OpenRouter chat backend for VOXDEV-AI (kept in repo; **not shown in Add API key / agents UI for now**).

- API: `POST https://openrouter.ai/api/v1/chat/completions` (OpenAI-compatible)
- Default model: `meta/muse-ember-1.1:free`
- Keys: encrypted `openrouter.key` under userData/ai-settings (+ gitignored `.voxdev/secrets` mirror) when wired from UI later
- Composer UI currently lists **Groq** and **Google** only

Do not hardcode API keys.
