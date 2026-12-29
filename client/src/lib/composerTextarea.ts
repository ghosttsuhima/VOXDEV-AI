/** Auto-grow composer textarea like Cursor; keep scroll when capped (scrollbar hidden via CSS). */
export function syncComposerTextareaHeight(
  el: HTMLTextAreaElement | null,
  maxPx = 140
): void {
  if (!el) return
  el.style.height = 'auto'
  const next = Math.min(el.scrollHeight, maxPx)
  el.style.height = `${next}px`
  el.style.overflowY = el.scrollHeight > maxPx ? 'auto' : 'hidden'
}
