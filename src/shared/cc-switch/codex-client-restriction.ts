export const CODEX_CLIENT_RESTRICTION = 'This account only allows Codex official clients'

/** Match only provider errors, including the JSON + SSE payload returned by older bridges. */
export function codexClientRestricted(status: number | undefined, message: unknown): boolean {
  return (
    typeof message === 'string' &&
    (status === 403 ||
      (status === undefined && /(?:unexpected status|HTTP) 403\b/i.test(message))) &&
    message.toLowerCase().includes(CODEX_CLIENT_RESTRICTION.toLowerCase())
  )
}
