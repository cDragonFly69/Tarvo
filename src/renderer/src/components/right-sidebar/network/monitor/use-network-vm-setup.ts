import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type {
  ShieldVmRuntimeStatus,
  ShieldVmSetupProgress
} from '../../../../../../shared/security/shield-types'
import {
  notifyShieldSnapshotSync,
  type ShieldSnapshotSyncPayload
} from '../../../native-chat/composer/shield/shield-snapshot-sync'
import {
  failedShieldVmSetupProgress,
  pendingVmSetupProgress
} from '../../../native-chat/composer/shield/shield-vm-setup-progress'
import { startVmSetupProgressPolling } from '../../../native-chat/composer/shield/shield-vm-setup-polling'
import { vmRuntimeInstalled } from '../../../native-chat/composer/shield/shield-vm-setup-card-model'
import { openShieldVmDownloadPage } from '../../../native-chat/composer/shield/shield-panel-api-dispatch'
import { readIsolationBridge } from './NetworkIsolationBridge'

/** vmRuntime from a shared health snapshot, or from an already adapted panel snapshot. */
export function vmRuntimeFromShieldSync(
  snap: ShieldSnapshotSyncPayload
): ShieldVmRuntimeStatus | null {
  if ('health' in snap) {
    return snap.health?.vmRuntime ?? null
  }
  return snap.vmRuntime ?? null
}

export function useNetworkVmSetup(isolationEnabled: boolean): {
  runtime: ShieldVmRuntimeStatus | null
  progress: ShieldVmSetupProgress | null
  actionNotice: string | null
  showCallout: boolean
  setup: () => Promise<void>
  launch: () => Promise<void>
  download: () => Promise<void>
  redetect: () => Promise<void>
  prepareAfterEnable: () => Promise<void>
  applyRuntimeFromSnapshot: (runtime: ShieldVmRuntimeStatus) => void
} {
  const [runtime, setRuntime] = useState<ShieldVmRuntimeStatus | null>(null)
  const [progress, setProgress] = useState<ShieldVmSetupProgress | null>(null)
  const [actionNotice, setActionNotice] = useState<string | null>(null)
  const runtimeRef = useRef(runtime)
  const progressRef = useRef(progress)
  const runningRef = useRef(false)
  const pollRef = useRef<{ clear: () => void } | null>(null)
  const genRef = useRef(0)
  const isolationEnabledRef = useRef(isolationEnabled)
  useLayoutEffect(() => {
    runtimeRef.current = runtime
    progressRef.current = progress
    isolationEnabledRef.current = isolationEnabled
  })

  const stopPoll = useCallback(() => {
    pollRef.current?.clear()
    pollRef.current = null
  }, [])

  useEffect(() => stopPoll, [stopPoll])

  const applyFrame = useCallback(
    (frame: ShieldVmSetupProgress) => {
      if (frame.vmRuntime) {
        setRuntime(frame.vmRuntime)
      }
      if (frame.snapshot) {
        notifyShieldSnapshotSync(frame.snapshot)
      }
      if (frame.active) {
        setProgress(frame)
        return
      }
      if (frame.step === 'failed') {
        setProgress(frame)
        setActionNotice(frame.error || frame.message || null)
        stopPoll()
        return
      }
      setProgress(null)
      setActionNotice(null)
      stopPoll()
    },
    [stopPoll]
  )

  const watchProgress = useCallback(
    (api: NonNullable<ReturnType<typeof readIsolationBridge>>, generation: number) => {
      if (typeof api.getShieldVmSetupProgress !== 'function') {
        return
      }
      stopPoll()
      pollRef.current = startVmSetupProgressPolling(api, (frame) => {
        if (generation === genRef.current) {
          applyFrame(frame)
        }
      })
    },
    [applyFrame, stopPoll]
  )

  const applyRuntimeFromSnapshot = useCallback(
    (next: ShieldVmRuntimeStatus) => {
      setRuntime(next)
      if (!next.available) {
        return
      }
      // The popover finished elsewhere. Drop the stale hint instead of waiting on this panel's poll.
      genRef.current += 1
      runningRef.current = false
      setProgress(null)
      setActionNotice(null)
      stopPoll()
    },
    [stopPoll]
  )

  const probe = useCallback(async (): Promise<ShieldVmRuntimeStatus | null> => {
    const api = readIsolationBridge()
    if (!api || typeof api.probeShieldVmRuntime !== 'function') {
      return null
    }
    try {
      const next = await api.probeShieldVmRuntime()
      setRuntime(next)
      return next
    } catch {
      return null
    }
  }, [])

  const setup = useCallback(async () => {
    if (runningRef.current || progressRef.current?.active) {
      return
    }
    const api = readIsolationBridge()
    if (!api) {
      return
    }
    runningRef.current = true
    const gen = genRef.current + 1
    genRef.current = gen
    setActionNotice(null)
    setProgress(pendingVmSetupProgress(runtimeRef.current, gen))
    watchProgress(api, gen)
    await (async () => {
      try {
        if (typeof api.setupShieldVmIsolation === 'function') {
          const finalFrame = await api.setupShieldVmIsolation({})
          if (gen === genRef.current && finalFrame) {
            applyFrame(finalFrame)
          }
          return
        }
        if (typeof api.launchShieldVmApp === 'function') {
          const launched = await api.launchShieldVmApp()
          if (gen !== genRef.current) {
            return
          }
          if (!launched.ok) {
            applyFrame(failedShieldVmSetupProgress(launched.message, `failed-${gen}`))
            return
          }
          setRuntime(launched.vmRuntime)
          setProgress(null)
          stopPoll()
          return
        }
        if (gen === genRef.current) {
          setProgress(null)
          stopPoll()
        }
      } catch (cause: unknown) {
        if (gen === genRef.current) {
          applyFrame(failedShieldVmSetupProgress(cause, `failed-${gen}`))
        }
      }
    })().finally(() => {
      runningRef.current = false
    })
  }, [applyFrame, stopPoll, watchProgress])

  const download = useCallback(async () => {
    const api = readIsolationBridge()
    if (api && typeof api.openShieldVmInstallPage === 'function') {
      await api.openShieldVmInstallPage()
      return
    }
    openShieldVmDownloadPage()
  }, [])

  const prepareAfterEnable = useCallback(async () => {
    const next = await probe()
    if (!isolationEnabledRef.current) {
      return
    }
    if (!next || next.available || progressRef.current?.active) {
      return
    }
    if (!vmRuntimeInstalled(next)) {
      return
    }
    await setup()
  }, [probe, setup])

  useEffect(() => {
    if (!isolationEnabled) {
      return
    }
    let cancelled = false
    const generationAtStart = genRef.current
    void (async () => {
      await probe()
      if (cancelled || genRef.current !== generationAtStart) {
        return
      }
      const api = readIsolationBridge()
      if (!api || typeof api.getShieldVmSetupProgress !== 'function') {
        return
      }
      const frame = await api.getShieldVmSetupProgress().catch(() => null)
      if (cancelled || genRef.current !== generationAtStart || !frame) {
        return
      }
      if (frame.active) {
        applyFrame(frame)
        watchProgress(api, generationAtStart)
        return
      }
      if (frame.step === 'failed') {
        applyFrame(frame)
      }
    })()
    return () => {
      cancelled = true
      if (genRef.current === generationAtStart) {
        stopPoll()
      }
    }
  }, [applyFrame, isolationEnabled, probe, stopPoll, watchProgress])

  const unavailable = Boolean(runtime && !runtime.available)
  const showCallout =
    isolationEnabled && (unavailable || Boolean(progress?.active) || progress?.step === 'failed')

  return {
    runtime,
    progress,
    actionNotice,
    showCallout,
    setup,
    launch: setup,
    download,
    redetect: async () => {
      await probe()
    },
    prepareAfterEnable,
    applyRuntimeFromSnapshot
  }
}
