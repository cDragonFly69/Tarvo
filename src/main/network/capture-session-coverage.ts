import type { SessionProxyApplicationState } from './proxy-session-application-state'

/** The webRequest observer stays on unless this session actually applied a local capture endpoint. */
export function sessionProxyUsesCapture(
  state: SessionProxyApplicationState | undefined,
  ownsEndpoint: (value: string) => boolean
): boolean {
  const result = state?.appliedResult
  return Boolean(result && ownsEndpoint(result.proxyRules))
}
