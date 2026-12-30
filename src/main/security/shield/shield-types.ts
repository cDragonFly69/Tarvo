export type ShieldProxyProtocol = 'socks5' | 'http' | 'https'

export class TavroShieldBlockedError extends Error {
  constructor(
    readonly code: 'SHIELD_PROXY_UNREACHABLE' | 'SHIELD_NO_PROXY_CONFIGURED',
    reason?: string
  ) {
    super(reason ?? code)
    this.name = 'TavroShieldBlockedError'
  }
}
