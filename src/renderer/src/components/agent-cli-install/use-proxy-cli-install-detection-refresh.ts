import { useEffect, useRef } from 'react'
import { useAppStore } from '@/store'
import type { ProxyCliInstallSnapshot } from '../../../../shared/network/proxy-cli-install'

/** Re-reads detected agents once an in-app CLI install succeeds so rows show the new CLI and version. */
export function useRefreshDetectionOnCliInstallSuccess(snapshot: ProxyCliInstallSnapshot): void {
  const handled = useRef(new Set<string>())

  useEffect(() => {
    const api = typeof window === 'undefined' ? undefined : window.api?.proxyCliInstall
    if (!api || typeof api !== 'object') {
      return
    }
    let changed = false
    for (const entry of snapshot.entries) {
      const operation = entry.operation
      if (operation?.phase !== 'succeeded' || handled.current.has(operation.id)) {
        continue
      }
      handled.current.add(operation.id)
      changed = true
    }
    if (!changed) {
      return
    }
    const store = useAppStore.getState()
    if (typeof store.refreshDetectedAgents === 'function') {
      void store.refreshDetectedAgents(undefined, { userInitiated: false }).catch(() => {})
    }
  }, [snapshot])
}
