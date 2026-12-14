# VOXDEV local data

`secrets/` holds **encrypted** API key mirrors for this project (Groq, Google; OpenRouter backend kept, UI hidden for now).

- Canonical store: Electron `userData/ai-settings/` (`groq.key`, `google.key`, optional `openrouter.key`)
- Project mirror: `.voxdev/secrets/*.key` (gitignored, OS `safeStorage` ciphertext)
- Saving one provider never deletes the other
- Custom agent labels live in `config.json` (`agentLabels`) — not secrets
- Never put plaintext keys in the repo or in chat

See `.gitignore` entries for `.voxdev/secrets/`.
