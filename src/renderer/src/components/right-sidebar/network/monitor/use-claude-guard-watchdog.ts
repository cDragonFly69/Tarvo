import { useCallback, useEffect, useMemo, useState } from 'react'
import type {
  ClaudeGuardAlert,
  ClaudeGuardApi,
  ClaudeGuardWatchdogSnapshot
} from '../../../../../../shared/security/claude-guard-types'
import type { ClaudeProxyGuardState } from '../../../../../../shared/network/managed-network'

export type ClaudeProxyGuardBridge = {
  getClaudeProxyGuardState?: () => Promise<ClaudeProxyGuardState>
  recheckClaudeProxyGuard?: () => Promise<ClaudeProxyGuardState>
  trustClaudeProxyEgress?: () => Promise<ClaudeProxyGuardState>
  switchClaudeProxyToSystem?: (suggestedUrl?: string) => Promise<ClaudeProxyGuardState>
  clearClaudeProxyBlockedLog?: () => Promise<ClaudeProxyGuardState>
  onClaudeProxyGuardChange?: (callback: (state: ClaudeProxyGuardState) => void) => () => void
}

function resolveClaudeGuardBridge(): ClaudeGuardApi | undefined {
  return (window as { api?: { claudeGuard?: ClaudeGuardApi } }).api?.claudeGuard
}

function resolveProxyGuardBridge(
  explicit?: ClaudeProxyGuardBridge
): ClaudeProxyGuardBridge | undefined {
  return explicit ?? window.api?.settings?.managedNetwork
}

function guardAlertsSignature(alerts: readonly ClaudeGuardAlert[]): string {
  return alerts.map((alert) => `${alert.kind}:${alert.count}:${alert.detectedAt}`).join('|')
}

export function useClaudeGuardWatchdog(
  visible: boolean,
  explicitApi?: ClaudeGuardApi,
  explicitProxyGuardApi?: ClaudeProxyGuardBridge
): {
  api: ClaudeGuardApi | undefined
  activeAlerts: ClaudeGuardAlert[]
  visibleAlerts: ClaudeGuardAlert[]
  proxyGuard: ClaudeProxyGuardState | null
  recheckingProxyGuard: boolean
  clearingBlockedLog: boolean
  trustingEgress: boolean
  switchingSystemProxy: boolean
  recheckProxyGuard: () => void
  clearBlockedLog: () => void
  trustEgress: () => void
  switchToSystemProxy: () => void
  dismiss: () => void
} {
  const [bridgeApi] = useState(() => resolveClaudeGuardBridge())
  const api = explicitApi ?? bridgeApi
  const [alerts, setAlerts] = useState<ClaudeGuardAlert[]>([])
  const [proxyGuard, setProxyGuard] = useState<ClaudeProxyGuardState | null>(null)
  const [recheckingProxyGuard, setRecheckingProxyGuard] = useState(false)
  const [clearingBlockedLog, setClearingBlockedLog] = useState(false)
  const [trustingEgress, setTrustingEgress] = useState(false)
  const [switchingSystemProxy, setSwitchingSystemProxy] = useState(false)
  const [dismissedSignature, setDismissedSignature] = useState<string | null>(null)

  useEffect(() => {
    if (!visible) {
      return
    }
    const managedNetwork = resolveProxyGuardBridge(explicitProxyGuardApi)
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
  }, [visible, explicitProxyGuardApi])

  const recheckProxyGuard = useCallback(() => {
    const managedNetwork = resolveProxyGuardBridge(explicitProxyGuardApi)
    if (!managedNetwork?.recheckClaudeProxyGuard || recheckingProxyGuard) {
      return
    }
    setRecheckingProxyGuard(true)
    void managedNetwork
      .recheckClaudeProxyGuard()
      .then((next) => {
        if (next) {
          setProxyGuard(next)
        }
      })
      .catch(() => {})
      .finally(() => {
        setRecheckingProxyGuard(false)
      })
  }, [explicitProxyGuardApi, recheckingProxyGuard])

  const clearBlockedLog = useCallback(() => {
    const managedNetwork = resolveProxyGuardBridge(explicitProxyGuardApi)
    if (!managedNetwork?.clearClaudeProxyBlockedLog || clearingBlockedLog) {
      return
    }
    setClearingBlockedLog(true)
    void managedNetwork
      .clearClaudeProxyBlockedLog()
      .then((next) => {
        if (next) {
          setProxyGuard(next)
        }
      })
      .catch(() => {})
      .finally(() => {
        setClearingBlockedLog(false)
      })
  }, [explicitProxyGuardApi, clearingBlockedLog])

  const trustEgress = useCallback(() => {
    const managedNetwork = resolveProxyGuardBridge(explicitProxyGuardApi)
    if (!managedNetwork?.trustClaudeProxyEgress || trustingEgress) {
      return
    }
    setTrustingEgress(true)
    void managedNetwork
      .trustClaudeProxyEgress()
      .then((next) => {
        if (next) {
          setProxyGuard(next)
        }
      })
      .catch(() => {})
      .finally(() => {
        setTrustingEgress(false)
      })
  }, [explicitProxyGuardApi, trustingEgress])

  const switchToSystemProxy = useCallback(() => {
    const managedNetwork = resolveProxyGuardBridge(explicitProxyGuardApi)
    if (!managedNetwork?.switchClaudeProxyToSystem || switchingSystemProxy) {
      return
    }
    setSwitchingSystemProxy(true)
    void managedNetwork
      .switchClaudeProxyToSystem(proxyGuard?.suggestedSystemProxyUrl ?? undefined)
      .then((next) => {
        if (next) {
          setProxyGuard(next)
        }
      })
      .catch(() => {})
      .finally(() => {
        setSwitchingSystemProxy(false)
      })
  }, [explicitProxyGuardApi, proxyGuard?.suggestedSystemProxyUrl, switchingSystemProxy])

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

  return {
    api,
    activeAlerts: combinedAlerts,
    visibleAlerts,
    proxyGuard,
    recheckingProxyGuard,
    clearingBlockedLog,
    trustingEgress,
    switchingSystemProxy,
    recheckProxyGuard,
    clearBlockedLog,
    trustEgress,
    switchToSystemProxy,
    dismiss
  }
}
