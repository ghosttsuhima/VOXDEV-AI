# VOXDEV local data

`secrets/` holds **encrypted** API key mirrors for this project (Groq, Google, …).

- Canonical store: Electron `userData/ai-settings/` (`groq.key`, `google.key`)
- Project mirror: `.voxdev/secrets/*.key` (gitignored, OS `safeStorage` ciphertext)
- Saving one provider never deletes the other
- Never put plaintext keys in the repo or in chat

See `.gitignore` entries for `.voxdev/secrets/`.
