import { useEffect, useState } from 'react'
import { useAppStore } from '@/store/index'

/** Tracks whether a newer Tavro bundle replaced this running app on disk. */
export function useAppBundleUpdatedPending(enabled = true): boolean {
  const [pending, setPending] = useState(false)

  useEffect(() => {
    if (!enabled) {
      return
    }
    const appApi = window.api?.app
    if (!appApi?.onAppBundleUpdated || !appApi?.getAppBundleUpdatedState) {
      return
    }
    let active = true
    const markPending = (): void => {
      if (active) {
        setPending(true)
      }
    }
    const unsubscribe = appApi.onAppBundleUpdated(markPending)
    void appApi.getAppBundleUpdatedState().then((updated) => {
      if (updated) {
        markPending()
      }
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [enabled])

  return enabled ? pending : false
}

/** Shared source of truth for external gear dot and internal Settings/About update dots. */
export function useHasPendingAppUpdate(appBundleUpdatedOverride?: boolean): boolean {
  const observedBundleUpdated = useAppBundleUpdatedPending(appBundleUpdatedOverride === undefined)
  const bundleUpdated = appBundleUpdatedOverride ?? observedBundleUpdated
  const updaterPending = useAppStore(
    (state) =>
      (state.updateStatus.state === 'available' && !state.updateStatus.externallyManaged) ||
      state.updateStatus.state === 'downloaded'
  )
  return bundleUpdated || updaterPending
}
