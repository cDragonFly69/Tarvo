import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  ClaudeGuardAlert,
  ClaudeGuardApi,
  ClaudeGuardWatchdogSnapshot
} from '../../../../../../shared/security/claude-guard-types'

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
  const [dismissedSignature, setDismissedSignature] = useState<string | null>(null)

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

  const currentSignature = useMemo(() => guardAlertsSignature(alerts), [alerts])
  const visibleAlerts = useMemo(
    () => (currentSignature && currentSignature !== dismissedSignature ? alerts : []),
    [alerts, currentSignature, dismissedSignature]
  )
  const dismiss = useCallback(() => {
    setDismissedSignature(currentSignature)
  }, [currentSignature])

  return { api, visibleAlerts, dismiss }
}
