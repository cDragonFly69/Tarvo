const KEPT_SEGMENTS = 3

/** Agents name files by absolute path; a row cut at its end would hide the file, so the front goes. */
export function nativeChatStepPath(path: string): string {
  if (!/^(?:[\\/~]|[A-Za-z]:[\\/])/.test(path)) {
    return path
  }
  const separator = path.includes('/') ? '/' : '\\'
  const segments = path.split(/[\\/]/).filter(Boolean)
  return segments.length > KEPT_SEGMENTS
    ? `…${separator}${segments.slice(-KEPT_SEGMENTS).join(separator)}`
    : path
}
