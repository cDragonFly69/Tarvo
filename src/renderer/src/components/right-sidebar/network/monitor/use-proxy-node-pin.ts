import { useCallback, useState } from 'react'
import type {
  NetworkMonitorApi,
  NetworkMonitorSnapshot,
  PinProxyNodeRequest,
  ProxyControllerState
} from '../../../../../../shared/security/network-monitor-types'
import { useTranslate } from '@/i18n/use-translate'

export function useProxyNodePin(
  resolveMonitor: () => NetworkMonitorApi | undefined,
  applySnapshot: (next: NetworkMonitorSnapshot | undefined) => void
) {
  const t = useTranslate()
  const [state, setState] = useState<ProxyControllerState | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(
    (monitor: NetworkMonitorApi | undefined, isDisposed?: () => boolean) => {
      if (!monitor?.getProxyControllerState) {
        return
      }
      void monitor
        .getProxyControllerState()
        .then((next) => {
          if (!isDisposed?.()) {
            setState(next)
          }
        })
        .catch(() => {})
    },
    []
  )

  const runAction = useCallback(
    (request: PinProxyNodeRequest) => {
      const monitor = resolveMonitor()
      if (!monitor?.pinProxyNode) {
        return
      }
      setBusy(true)
      setError(null)
      void monitor
        .pinProxyNode(request)
        .then((next) => {
          setState(next)
          return monitor.refreshNetworkEgress().then((snap) => applySnapshot(snap))
        })
        .catch(() => {
          setError(
            t(
              'components.rightSidebar.network.nodePinError',
              'Could not update the proxy node. Make sure your proxy app is running and try again.'
            )
          )
        })
        .finally(() => setBusy(false))
    },
    [applySnapshot, resolveMonitor, t]
  )

  return { state, busy, error, refresh, runAction }
}
