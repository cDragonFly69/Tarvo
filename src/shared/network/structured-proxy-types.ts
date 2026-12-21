export const STRUCTURED_PROXY_PROTOCOLS = ['http', 'https', 'socks4', 'socks5'] as const
export type StructuredProxyProtocol = (typeof STRUCTURED_PROXY_PROTOCOLS)[number]

export const STRUCTURED_PROXY_OVERRIDE_SCHEMES = ['http', 'https', 'ftp'] as const
export type StructuredProxyOverrideScheme = (typeof STRUCTURED_PROXY_OVERRIDE_SCHEMES)[number]

export type StructuredProxyServer = {
  protocol: StructuredProxyProtocol
  host: string
  port: number
  username: string
  password: string
}

export type StructuredProxyOverride = {
  protocol: StructuredProxyProtocol
  host: string
  port: number
}

export type StructuredProxyNode = StructuredProxyServer & { id: string }

export type StructuredProxyConfig = {
  nodes?: StructuredProxyNode[]
  version: 1
  defaultServer: StructuredProxyServer
  overrides: Partial<Record<StructuredProxyOverrideScheme, StructuredProxyOverride>>
  proxyDnsViaSocks: boolean
}

export const STRUCTURED_PROXY_FAILURE_COPY = {
  invalidConfig: 'The proxy configuration is invalid.',
  unsupportedProtocol: 'Choose HTTP, HTTPS, SOCKS4, or SOCKS5.',
  missingHost: 'Enter a proxy server host.',
  invalidHost: 'Proxy server host contains unsupported characters.',
  invalidPort: 'Enter a port from 1 to 65535.',
  invalidCredentials: 'Username or password contains unsupported characters.',
  invalidOverride:
    'Complete both the server and port for a protocol override, or leave the row empty.',
  tooLong: 'The proxy configuration is too long.'
} as const

export type StructuredProxyFailureCode = keyof typeof STRUCTURED_PROXY_FAILURE_COPY

export type StructuredProxyValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; code: StructuredProxyFailureCode; message: string }

export const DEFAULT_PROXY_BYPASS_HOSTS = ['127.0.0.1', '::1', 'localhost'] as const
export const DEFAULT_PROXY_BYPASS_RULES = DEFAULT_PROXY_BYPASS_HOSTS.join(';')
export const DEFAULT_PROXY_BYPASS_TEXT = DEFAULT_PROXY_BYPASS_HOSTS.join('\n')

export type StructuredProxySetting = {
  /** JSON-encoded structured proxy profile; protected at rest and synced with httpProxyUrl. */
  httpProxyConfig?: string
}
