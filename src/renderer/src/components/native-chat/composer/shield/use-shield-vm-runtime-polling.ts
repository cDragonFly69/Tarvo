import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import { useWindowVisible } from '@/lib/window-activity/window-engagement'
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

const VM_RUNTIME_POLL_INTERVAL_MS = 3500

function readDocumentVisible(): boolean {
  return typeof document === 'undefined' || document.visibilityState !== 'hidden'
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
  // Window visibility from the shared engagement channel (DOM visibility + main's focused/visible/not-minimized report).
  const windowVisible = useWindowVisible() && readDocumentVisible()
  const [pageVisible, setPageVisible] = useState(() => readDocumentVisible())
  const visible = windowVisible && pageVisible

  useEffect(() => {
    if (typeof document === 'undefined') {
      return
    }
    const onVisibilityChange = () => setPageVisible(readDocumentVisible())
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [])

  const refreshVmRuntime = useCallback((): Promise<void> => {
    if (!readDocumentVisible()) {
      return Promise.resolve()
    }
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

  const restoreSyncDoneRef = useRef(false)
  useEffect(() => {
    if (!open || !visible) {
      restoreSyncDoneRef.current = false
      return
    }
    if (!restoreSyncDoneRef.current) {
      restoreSyncDoneRef.current = true
      void syncVmSetupProgress()
    }
    void refreshVmRuntime()

    const scheduleRefresh = () => {
      if (vmFocusDebounceRef.current) {
        clearTimeout(vmFocusDebounceRef.current)
      }
      vmFocusDebounceRef.current = setTimeout(() => {
        vmFocusDebounceRef.current = null
        if (mountedRef.current && readDocumentVisible()) {
          void refreshVmRuntime()
        }
      }, 200)
    }

    const onFocus = () => scheduleRefresh()
    const onVisibilityChange = () => {
      if (readDocumentVisible()) {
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
  }, [open, visible, tier, mountedRef, refreshVmRuntime, syncVmSetupProgress])

  useEffect(() => {
    const shouldPoll =
      open && visible && tier === 'container' && !vmAvailable && !vmSetupProgress?.active
    if (!shouldPoll) {
      return
    }
    return installWindowVisibilityInterval({
      run: () => {
        if (mountedRef.current && readDocumentVisible()) {
          void refreshVmRuntime()
        }
      },
      runOnInstall: false,
      intervalMs: VM_RUNTIME_POLL_INTERVAL_MS,
      pauseWhenUnfocused: false
    })
  }, [open, visible, tier, vmAvailable, vmSetupProgress?.active, mountedRef, refreshVmRuntime])
}
