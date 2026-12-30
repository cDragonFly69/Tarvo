const INTERNAL_PROTOCOL_TITLE = /^(?:codex|claude|gemini|antigravity|tavro|orca):\/\/\S+/i
const RAW_API_ERROR_TITLE = /^(?:api\s+error|http\s+error|http)\s*:?\s*[45]\d{2}\b/i

// A pasted session address names a chat, not a task; keep whatever the user wrote after it.
const SESSION_ADDRESS_PREFIX = /^(?:(?:tavro|orca)_session_id:\S+\s*)+/i

/** Reject internal protocol URIs and raw HTTP error strings so sidebar rows keep readable task titles. */
export function sanitizeSidebarSessionTitle(raw: string | null | undefined): string {
  const trimmed = raw?.trim().replace(SESSION_ADDRESS_PREFIX, '') ?? ''
  if (!trimmed) {
    return ''
  }
  if (INTERNAL_PROTOCOL_TITLE.test(trimmed) || RAW_API_ERROR_TITLE.test(trimmed)) {
    return ''
  }
  return trimmed
}
