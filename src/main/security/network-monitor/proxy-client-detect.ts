import type { LocalProxyCandidate } from '../shield/shield-auto-detect'

type ProxyClientRule = { name: string; pattern: RegExp }

const PROXY_CLIENTS: readonly ProxyClientRule[] = [
  { name: 'FlClash', pattern: /flclash/i },
  { name: 'Clash Verge', pattern: /clash[-_ ]?verge|clash-verge-rev/i },
  { name: 'Mihomo', pattern: /mihomo/i },
  { name: 'Clash', pattern: /\bclash\b/i },
  { name: 'Shadowrocket', pattern: /shadowrocket/i },
  { name: 'Surge', pattern: /surge/i },
  { name: 'Sing-box', pattern: /sing[-_ ]?box/i },
  { name: 'V2Ray', pattern: /v2ray|v2rayu|v2rayx/i }
]

export const DIRECT_CONNECTION_NAME = '系统直连'

export function identifyProxyClient(processNames: readonly string[]): string | null {
  for (const rule of PROXY_CLIENTS) {
    if (processNames.some((name) => rule.pattern.test(name))) {
      return rule.name
    }
  }
  return null
}

export function resolveProxyClientName(
  processNames: readonly string[],
  candidates: readonly LocalProxyCandidate[]
): string {
  const identified = identifyProxyClient(processNames)
  if (identified) {
    return identified
  }
  if (candidates.length === 0) {
    return DIRECT_CONNECTION_NAME
  }
  return candidates[0]?.source === 'scutil' ? '系统代理' : '本机代理'
}
