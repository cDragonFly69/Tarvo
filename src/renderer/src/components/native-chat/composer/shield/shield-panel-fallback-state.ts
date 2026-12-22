import type { ShieldNodeInput, ShieldSettings, ShieldSnapshot } from './shield-panel-types'

export function applyFallbackSettings(
  prev: ShieldSnapshot,
  patch: Partial<ShieldSettings>
): ShieldSnapshot {
  const nextSettings = { ...prev.settings, ...patch }
  const checks = prev.checks.map((item) => {
    if (nextSettings.tier === 'off') {
      return { ...item, status: 'off' as const }
    }
    if (item.id === 'killSwitch') {
      return {
        ...item,
        status: nextSettings.killSwitchEnabled
          ? prev.proxyConnected
            ? ('ok' as const)
            : ('error' as const)
          : ('warn' as const)
      }
    }
    return item.status === 'off' ? { ...item, status: 'ok' as const } : item
  })
  return {
    ...prev,
    settings: nextSettings,
    checks
  }
}

export function applyFallbackUpsertNode(
  prev: ShieldSnapshot,
  node: ShieldNodeInput
): ShieldSnapshot {
  const id = node.id ?? `node-${Date.now()}`
  const nextNode = { ...node, id }
  const exists = prev.nodes.some((item) => item.id === id)
  return {
    ...prev,
    nodes: exists
      ? prev.nodes.map((item) => (item.id === id ? { ...item, ...nextNode } : item))
      : [...prev.nodes, nextNode]
  }
}

export function applyFallbackDeleteNode(prev: ShieldSnapshot, nodeId: string): ShieldSnapshot {
  return {
    ...prev,
    nodes: prev.nodes.filter((item) => item.id !== nodeId),
    account:
      prev.account.boundNodeId === nodeId ? { ...prev.account, boundNodeId: null } : prev.account
  }
}
