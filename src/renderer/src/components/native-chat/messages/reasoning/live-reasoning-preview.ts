const MAX_LIVE_PREVIEW_CHARS = 120

/** Latest non-empty thought line for immediate streaming feedback while collapsed. */
export function liveReasoningPreview(markdown: string): string {
  const lines = markdown.split(/\r?\n/u)
  for (let index = lines.length - 1; index >= 0; index--) {
    const cleaned = lines[index]!.replace(/^\s*(?:#{1,6}\s+|[-*+]\s+|\d+\.\s+|>\s+)/u, '')
      .replace(/[*_`~]+/gu, '')
      .replace(/\s+/gu, ' ')
      .trim()
    if (cleaned.length > 0) {
      return cleaned.length > MAX_LIVE_PREVIEW_CHARS
        ? `${cleaned.slice(0, MAX_LIVE_PREVIEW_CHARS - 1)}…`
        : cleaned
    }
  }
  return ''
}
