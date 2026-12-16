// Redacts credentials from error text, including passwords with unescaped bare `@` characters.

const URL_USERINFO_PATTERN = /\b([a-z][a-z0-9+.-]*:\/\/)([^/\s?#]*@)/gi

/** Redacts userinfo up to the last `@` in each URL authority so bare-`@` passwords never leak. */
export function redactAgentCliUpdateCredentials(value: unknown): string {
  const text = value instanceof Error ? value.message : String(value)
  return text.replace(URL_USERINFO_PATTERN, '$1***@')
}
