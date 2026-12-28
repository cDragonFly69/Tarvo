import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  ClaudeGuardAlert,
  ClaudeGuardApi,
  ClaudeGuardWatchdogSnapshot
} from '../../../../../../shared/security/claude-guard-types'
import type { ClaudeProxyGuardState } from '../../../../../../shared/network/managed-network'

function resolveClaudeGuardBridge(): ClaudeGuardApi | undefined {
  return (window as { api?: { claudeGuard?: ClaudeGuardApi } }).api?.claudeGuard
}

function guardAlertsSignature(alerts: readonly ClaudeGuardAlert[]): string {
  return alerts.map((alert) => `${alert.kind}:${alert.count}:${alert.detectedAt}`).join('|')
}

export function useClaudeGuardWatchdog(
  visible: boolean,
  explicitApi?: ClaudeGuardApi
): {
  api: ClaudeGuardApi | undefined
  visibleAlerts: ClaudeGuardAlert[]
  dismiss: () => void
} {
  const apiRef = useRef(resolveClaudeGuardBridge())
  const api = explicitApi ?? apiRef.current
  const [alerts, setAlerts] = useState<ClaudeGuardAlert[]>([])
  const [proxyGuard, setProxyGuard] = useState<ClaudeProxyGuardState | null>(null)
  const [dismissedSignature, setDismissedSignature] = useState<string | null>(null)

  useEffect(() => {
    if (!visible) {
      return
    }
    const managedNetwork = window.api?.settings?.managedNetwork
    if (!managedNetwork?.getClaudeProxyGuardState && !managedNetwork?.onClaudeProxyGuardChange) {
      return
    }
    let disposed = false
    const apply = (next: ClaudeProxyGuardState | undefined): void => {
      if (!disposed && next) {
        setProxyGuard(next)
      }
    }
    const unsubscribe = managedNetwork.onClaudeProxyGuardChange?.(apply)
    void managedNetwork
      .getClaudeProxyGuardState?.()
      .then(apply)
      .catch(() => {})
    return () => {
      disposed = true
      unsubscribe?.()
    }
  }, [visible])

  useEffect(() => {
    if (!visible || !api) {
      return
    }
    let disposed = false
    let unsubscribe: (() => void) | undefined
    const applySnapshot = (next: ClaudeGuardWatchdogSnapshot | undefined): void => {
      if (!disposed && next) {
        setAlerts(next.alerts)
      }
    }
    const start = (): void => {
      if (disposed || unsubscribe) {
        return
      }
      unsubscribe = api.onWatchdogUpdate(applySnapshot)
      api.setWatchdogWindowVisible(true)
    }
    const stop = (): void => {
      unsubscribe?.()
      unsubscribe = undefined
      api.setWatchdogWindowVisible(false)
    }
    if (document.visibilityState !== 'hidden') {
      start()
    }
    void api
      .getWatchdogSnapshot()
      .then(applySnapshot)
      .catch(() => {})
    const onVisibility = (): void => {
      if (document.visibilityState === 'hidden') {
        stop()
        return
      }
      start()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      disposed = true
      document.removeEventListener('visibilitychange', onVisibility)
      stop()
    }
  }, [visible, api])

  const combinedAlerts = useMemo<ClaudeGuardAlert[]>(() => {
    if (!proxyGuard?.blocked) {
      return alerts
    }
    const stallAlert: ClaudeGuardAlert = {
      kind: 'proxy-stalled',
      detectedAt: proxyGuard.blockedAt ?? 0,
      count: Math.max(1, proxyGuard.blockedRequestCount)
    }
    return [stallAlert, ...alerts.filter((alert) => alert.kind !== 'proxy-stalled')]
  }, [alerts, proxyGuard])

  const currentSignature = useMemo(() => guardAlertsSignature(combinedAlerts), [combinedAlerts])
  const visibleAlerts = useMemo(
    () => (currentSignature && currentSignature !== dismissedSignature ? combinedAlerts : []),
    [combinedAlerts, currentSignature, dismissedSignature]
  )
  const dismiss = useCallback(() => {
    setDismissedSignature(currentSignature)
  }, [currentSignature])

  return { api, visibleAlerts, dismiss }
}
