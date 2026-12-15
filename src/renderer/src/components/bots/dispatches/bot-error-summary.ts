const LONG_ERROR_LENGTH = 180
const SUMMARY_LENGTH = 84
const DIAGNOSTIC =
  /^(?:(?:codex is retrying:\s*)?reconnecting|unexpected status|responseStreamDisconnected|HTTP\/[\d.]+ [45]\d\d|\w*Error:|(?:error|failed):|[45]\d\d (?:bad gateway|unauthorized|forbidden|service unavailable|too many requests|gateway timeout))/im

export function botErrorSummary(
  text: string,
  notice = false
): { prefix: string; summary: string; original: string; suffix: string } | null {
  const start = notice ? 0 : text.search(DIAGNOSTIC)
  if (start < 0 || text.includes('\x60\x60\x60')) {
    return null
  }
  const rest = text.slice(start)
  const paragraphEnd = notice ? -1 : rest.search(/\r?\n[ \t]*\r?\n/)
  const original = paragraphEnd === -1 ? rest : rest.slice(0, paragraphEnd)
  if (original.length < LONG_ERROR_LENGTH && original.split('\n', 3).length < 3) {
    return null
  }
  const status = original.match(
    /(?:^|\b(?:status|HTTP\/[\d.]+|error)[: ]+)([45]\d\d\b[^\r\n{<]*)/im
  )?.[1]
  const retries = original.match(/reconnecting[.…\s]*(\d+\/\d+)/i)?.[1]
  const first = status || original.trim().split('\n', 1)[0] || ''
  const summary = first.trim().slice(0, SUMMARY_LENGTH)
  return {
    prefix: text.slice(0, start),
    original,
    suffix: rest.slice(original.length),
    summary: retries && !summary.includes(retries) ? `${summary} · ${retries}` : summary
  }
}
