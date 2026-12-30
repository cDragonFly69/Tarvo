import { useCallback, useEffect, useMemo, useState } from 'react'
import type {
  ClaudeGuardAlert,
  ClaudeGuardApi,
  ClaudeGuardWatchdogSnapshot
} from '../../../../../../shared/security/claude-guard-types'
import {
  useClaudeProxyGuard,
  type ClaudeProxyGuardBridge
} from '../../../notifications/use-claude-proxy-guard'

function resolveClaudeGuardBridge(): ClaudeGuardApi | undefined {
  return (window as { api?: { claudeGuard?: ClaudeGuardApi } }).api?.claudeGuard
}

function guardAlertsSignature(alerts: readonly ClaudeGuardAlert[]): string {
  return alerts.map((alert) => `${alert.kind}:${alert.count}:${alert.detectedAt}`).join('|')
}

export function useClaudeGuardWatchdog(
  visible: boolean,
  explicitApi?: ClaudeGuardApi,
  explicitProxyGuardApi?: ClaudeProxyGuardBridge
) {
  const api = explicitApi ?? resolveClaudeGuardBridge()
  const guard = useClaudeProxyGuard(
    explicitProxyGuardApi ?? window.api?.settings?.managedNetwork,
    visible
  )
  const { proxyGuard } = guard
  const [alerts, setAlerts] = useState<ClaudeGuardAlert[]>([])
  const [dismissedSignature, setDismissedSignature] = useState<string | null>(null)

  useEffect(() => {
    if (!visible || !api) {
      return
    }
    let disposed = false
    let receivedPush = false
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
      unsubscribe = api.onWatchdogUpdate((next) => {
        receivedPush = true
        applySnapshot(next)
      })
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
      .then((next) => {
        if (!receivedPush) {
          applySnapshot(next)
        }
      })
      .catch((error: unknown) => console.warn('Could not read Claude watchdog status', error))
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
    if (!proxyGuard) {
      return alerts
    }
    const otherAlerts = alerts.filter((alert) => alert.kind !== 'proxy-stalled')
    if (!proxyGuard.blocked) {
      return otherAlerts
    }
    const stallAlert: ClaudeGuardAlert = {
      kind: 'proxy-stalled',
      detectedAt: proxyGuard.blockedAt ?? 0,
      count: Math.max(1, proxyGuard.blockedRequestCount)
    }
    return [stallAlert, ...otherAlerts]
  }, [alerts, proxyGuard])

  const currentSignature = useMemo(() => guardAlertsSignature(combinedAlerts), [combinedAlerts])
  const visibleAlerts = useMemo(
    () => (currentSignature && currentSignature !== dismissedSignature ? combinedAlerts : []),
    [combinedAlerts, currentSignature, dismissedSignature]
  )
  const dismiss = useCallback(() => {
    setDismissedSignature(currentSignature)
  }, [currentSignature])

  return {
    api,
    activeAlerts: combinedAlerts,
    visibleAlerts,
    ...guard,
    dismiss
  }
}
