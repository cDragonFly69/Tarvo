import { useCallback, useEffect, useRef, type MutableRefObject } from 'react'
import type { ShieldVmSetupProgress } from '../../../../../../shared/security/shield-types'
import { probeShieldVmRuntimeViaApi, readShieldApi } from './shield-panel-api-dispatch'
import type { ShieldSnapshot } from './shield-panel-types'

type UseShieldVmRuntimePollingParams = {
  open: boolean
  tier: ShieldSnapshot['settings']['tier']
  vmAvailable: boolean
  vmSetupProgress: ShieldVmSetupProgress | null
  mountedRef: MutableRefObject<boolean>
  commitSnapshot: (updater: ShieldSnapshot | ((prev: ShieldSnapshot) => ShieldSnapshot)) => void
  probeHealth: () => Promise<void>
  syncVmSetupProgress: () => Promise<void>
}

export function useShieldVmRuntimePolling({
  open,
  tier,
  vmAvailable,
  vmSetupProgress,
  mountedRef,
  commitSnapshot,
  probeHealth,
  syncVmSetupProgress
}: UseShieldVmRuntimePollingParams): void {
  const vmProbeInFlightRef = useRef<Promise<void> | null>(null)
  const vmFocusDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const refreshVmRuntime = useCallback((): Promise<void> => {
    if (vmProbeInFlightRef.current) {
      return vmProbeInFlightRef.current
    }
    const shieldApi = readShieldApi()
    if (!shieldApi) {
      return Promise.resolve()
    }
    const task = (async () => {
      try {
        const nextRuntime = await probeShieldVmRuntimeViaApi(shieldApi)
        if (!mountedRef.current || !nextRuntime) {
          return
        }
        let shouldTriggerHealthProbe = false
        commitSnapshot((prev) => {
          const cur = prev.vmRuntime
          if (
            cur &&
            cur.state === nextRuntime.state &&
            cur.available === nextRuntime.available &&
            cur.backend === nextRuntime.backend &&
            cur.installedAppName === nextRuntime.installedAppName &&
            cur.version === nextRuntime.version
          ) {
            return prev
          }
          if (
            (nextRuntime.state === 'running' && cur?.state !== 'running') ||
            (nextRuntime.available && !cur?.available)
          ) {
            shouldTriggerHealthProbe = true
          }
          return {
            ...prev,
            vmRuntime: nextRuntime
          }
        })
        if (shouldTriggerHealthProbe && mountedRef.current) {
          await probeHealth()
        }
      } catch {
        // Silent background refresh should not surface transient errors
      }
    })().finally(() => {
      vmProbeInFlightRef.current = null
    })
    vmProbeInFlightRef.current = task
    return task
  }, [commitSnapshot, mountedRef, probeHealth])

  useEffect(() => {
    if (!open) {
      return
    }
    void syncVmSetupProgress()
    void refreshVmRuntime()

    const scheduleRefresh = () => {
      if (vmFocusDebounceRef.current) {
        clearTimeout(vmFocusDebounceRef.current)
      }
      vmFocusDebounceRef.current = setTimeout(() => {
        vmFocusDebounceRef.current = null
        if (mountedRef.current) {
          void refreshVmRuntime()
        }
      }, 200)
    }

    const onFocus = () => scheduleRefresh()
    const onVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        scheduleRefresh()
      }
    }

    if (typeof window !== 'undefined') {
      window.addEventListener('focus', onFocus)
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange)
    }

    return () => {
      if (vmFocusDebounceRef.current) {
        clearTimeout(vmFocusDebounceRef.current)
        vmFocusDebounceRef.current = null
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', onFocus)
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange)
      }
    }
  }, [open, tier, mountedRef, refreshVmRuntime, syncVmSetupProgress])

  useEffect(() => {
    const shouldPoll = open && tier === 'container' && !vmAvailable && !vmSetupProgress?.active
    if (!shouldPoll) {
      return
    }
    const timer = setInterval(() => {
      if (mountedRef.current) {
        void refreshVmRuntime()
      }
    }, 3500)
    return () => {
      clearInterval(timer)
    }
  }, [open, tier, vmAvailable, vmSetupProgress?.active, mountedRef, refreshVmRuntime])
}
