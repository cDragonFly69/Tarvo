import {
  SHIELD_REDACTED_PASSWORD_MASK,
  type ShieldProxyNode,
  type ShieldSettings
} from '../../../shared/security/shield-types'

export function buildShieldNodeUrl(node: ShieldProxyNode): string {
  const protocol = node.protocol === 'socks5' ? 'socks5h:' : `${node.protocol}:`
  const rawHost = node.host.trim()
  const formattedHost = rawHost.includes(':') && !rawHost.startsWith('[') ? `[${rawHost}]` : rawHost
  const url = new URL(`${protocol}//${formattedHost}:${node.port}`)
  if (node.username) {
    url.username = node.username
  }
  if (node.password) {
    url.password = node.password
  }
  return url.href
}

export function redactShieldSettings(settings: ShieldSettings): ShieldSettings {
  return {
    ...settings,
    nodes: settings.nodes.map((node) => ({
      ...node,
      ...(node.password ? { password: SHIELD_REDACTED_PASSWORD_MASK } : {})
    })),
    bindings: settings.bindings.map((binding) => ({ ...binding }))
  }
}
