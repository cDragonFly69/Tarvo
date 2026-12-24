import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  NetworkMonitorApi,
  NetworkMonitorSnapshot
} from '../../../../../../shared/security/network-monitor-types'
import type {
  ShieldSnapshot,
  ShieldVmMemoryReclaim
} from '../../../../../../shared/security/shield-types'

const IDLE_VM_MEMORY_RECLAIM: ShieldVmMemoryReclaim = { state: 'idle' }
import { useTranslate } from '@/i18n/use-translate'
import { selectVisibleNetworkAgents } from './network-monitor-format'
import {
  isSharedIsolationEnabled,
  notifyShieldSnapshotSync,
  showShieldEnvironmentSwitchToast,
  subscribeShieldSnapshotSync
} from '../../../native-chat/composer/shield/shield-snapshot-sync'
import { readIsolationBridge, writeIsolationEnabled } from './NetworkIsolationBridge'
import { ShieldVmMemoryReclaimControls } from '../../../native-chat/composer/shield/ShieldVmMemoryReclaimControls'
import { ShieldVmSetupCallout } from '../../../native-chat/composer/shield/ShieldVmSetupCallout'
import { NetworkAgentHealthList } from './NetworkAgentHealthList'
import { NetworkEgressCard } from './NetworkEgressCard'
import { NetworkRecentConnectionList } from './NetworkRecentConnectionList'
import { useNetworkVmSetup, vmRuntimeFromShieldSync } from './use-network-vm-setup'

const EMPTY_SNAPSHOT: NetworkMonitorSnapshot = {
  proxyClientName: '系统直连',
  egress: null,
  totals: { blocked: 0, direct: 0 },
  agents: [],
  recentConnections: [],
  updatedAt: 0
}

function resolveMonitorBridge(): NetworkMonitorApi | undefined {
  return (window as { api?: { networkMonitor?: NetworkMonitorApi } }).api?.networkMonitor
}

export function NetworkMonitorPanel({
  api,
  visible
}: {
  api?: NetworkMonitorApi
  visible: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const [snapshot, setSnapshot] = useState<NetworkMonitorSnapshot>(EMPTY_SNAPSHOT)
  const [refreshing, setRefreshing] = useState(false)
  const [isolationEnabled, setIsolationEnabled] = useState(false)
  const [isolationBusy, setIsolationBusy] = useState(false)
  const [isolationError, setIsolationError] = useState<string | null>(null)
  const [autoStopVm, setAutoStopVm] = useState(true)
  const [vmMemoryReclaim, setVmMemoryReclaim] =
    useState<ShieldVmMemoryReclaim>(IDLE_VM_MEMORY_RECLAIM)
  const vmSetup = useNetworkVmSetup(isolationEnabled)
  const { prepareAfterEnable, applyRuntimeFromSnapshot } = vmSetup
  const monitorRef = useRef(resolveMonitorBridge())
  // Bumped by every user toggle so a slow initial read can never roll back the click.
  const isolationGeneration = useRef(0)

  const applySnapshot = useCallback((next: NetworkMonitorSnapshot | undefined) => {
    if (next) {
      setSnapshot(next)
    }
  }, [])

  useEffect(() => {
    if (!visible) {
      return
    }
    const monitor = api ?? monitorRef.current
    if (!monitor) {
      return
    }
    let disposed = false
    let unsubscribe: (() => void) | undefined
    const subscribe = (): void => {
      if (disposed) {
        return
      }
      unsubscribe = monitor.onNetworkMonitorUpdate((next) => applySnapshot(next))
      monitor.setNetworkMonitorActive(true)
    }
    const unsubscribeAll = (): void => {
      unsubscribe?.()
      unsubscribe = undefined
      monitor.setNetworkMonitorActive(false)
    }
    subscribe()
    setRefreshing(true)
    void monitor
      .getNetworkMonitorSnapshot()
      .then((next) => !disposed && applySnapshot(next))
      .catch(() => {})
      .then(() => {
        if (disposed) {
          return
        }
        return monitor.refreshNetworkEgress().then((next) => !disposed && applySnapshot(next))
      })
      .catch(() => {})
      .finally(() => {
        if (!disposed) {
          setRefreshing(false)
        }
      })
    const onVisibility = (): void => {
      if (document.visibilityState === 'hidden') {
        unsubscribeAll()
        return
      }
      subscribe()
      void monitor
        .refreshNetworkEgress()
        .then((next) => !disposed && applySnapshot(next))
        .catch(() => {})
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      disposed = true
      document.removeEventListener('visibilitychange', onVisibility)
      unsubscribeAll()
    }
  }, [visible, api, applySnapshot])

  useEffect(() => {
    if (!visible) {
      return
    }
    const isolation = readIsolationBridge()
    if (!isolation) {
      return
    }
    let cancelled = false
    const generation = isolationGeneration.current
    void isolation
      .getShieldSnapshot()
      .then((snap) => {
        if (cancelled || isolationGeneration.current !== generation) {
          return
        }
        setIsolationEnabled(isSharedIsolationEnabled(snap))
        setAutoStopVm(snap.settings.autoStopVmOnClose !== false)
        setVmMemoryReclaim(snap.vmMemoryReclaim ?? IDLE_VM_MEMORY_RECLAIM)
      })
      .catch(() => {})
    const syncFromSnapshot = (snap: Parameters<typeof isSharedIsolationEnabled>[0]): void => {
      if (cancelled) {
        return
      }
      isolationGeneration.current += 1
      setIsolationEnabled(isSharedIsolationEnabled(snap))
      setAutoStopVm(snap.settings.autoStopVmOnClose !== false)
      setVmMemoryReclaim(snap.vmMemoryReclaim ?? IDLE_VM_MEMORY_RECLAIM)
      const vmRuntime = vmRuntimeFromShieldSync(snap)
      if (vmRuntime) {
        applyRuntimeFromSnapshot(vmRuntime)
      }
    }
    const unsubLocal = subscribeShieldSnapshotSync(syncFromSnapshot)
    const unsubIpc = isolation.onShieldSnapshotChange?.(syncFromSnapshot)
    return () => {
      cancelled = true
      unsubLocal()
      unsubIpc?.()
    }
  }, [applyRuntimeFromSnapshot, visible])

  const handleRefresh = useCallback(() => {
    const monitor = api ?? monitorRef.current
    if (!monitor) {
      return
    }
    setRefreshing(true)
    void monitor
      .refreshNetworkEgress()
      .then((next) => applySnapshot(next))
      .catch(() => {})
      .finally(() => setRefreshing(false))
  }, [api, applySnapshot])

  const handleToggleIsolation = useCallback(
    (enabled: boolean) => {
      const isolation = readIsolationBridge()
      if (!isolation) {
        return
      }
      isolationGeneration.current += 1
      setIsolationBusy(true)
      setIsolationError(null)
      // Flip the switch immediately; the store's saved value settles it when the write answers.
      setIsolationEnabled(enabled)
      void writeIsolationEnabled(isolation, enabled)
        .then((result) => {
          setIsolationEnabled(result.enabled)
          setIsolationError(result.ok ? null : '设置没有保存成功，请重试')
          if (result.ok) {
            showShieldEnvironmentSwitchToast({
              prevTier: enabled ? 'off' : 'container',
              nextTier: result.enabled ? 'container' : 'off',
              environmentSwitch: result.snapshot?.environmentSwitch
            })
            if (result.enabled) {
              void prepareAfterEnable()
            }
          }
        })
        .catch(() => {
          setIsolationEnabled(!enabled)
          setIsolationError('设置没有保存成功，请重试')
        })
        .finally(() => setIsolationBusy(false))
    },
    [prepareAfterEnable]
  )

  const handleToggleAutoStop = useCallback((enabled: boolean) => {
    const isolation = readIsolationBridge()
    if (!isolation) {
      return
    }
    setAutoStopVm(enabled)
    void isolation
      .updateShieldSettings({ autoStopVmOnClose: enabled })
      .then((snap: ShieldSnapshot) => {
        setAutoStopVm(snap.settings.autoStopVmOnClose !== false)
        setVmMemoryReclaim(snap.vmMemoryReclaim ?? IDLE_VM_MEMORY_RECLAIM)
        notifyShieldSnapshotSync(snap)
      })
      .catch(() => setAutoStopVm(!enabled))
  }, [])

  const handleReclaimNow = useCallback(() => {
    const isolation = readIsolationBridge()
    if (!isolation?.reclaimShieldVmMemory) {
      return
    }
    setVmMemoryReclaim({ state: 'reclaiming' })
    void isolation
      .reclaimShieldVmMemory()
      .then((snap) => {
        setVmMemoryReclaim(snap.vmMemoryReclaim ?? IDLE_VM_MEMORY_RECLAIM)
        notifyShieldSnapshotSync(snap)
      })
      .catch(() => setVmMemoryReclaim(IDLE_VM_MEMORY_RECLAIM))
  }, [])

  // Derived here, not inside a store selector: filtering allocates a new array.
  const activeAgents = useMemo(
    () => selectVisibleNetworkAgents(snapshot.agents, snapshot.recentConnections),
    [snapshot.agents, snapshot.recentConnections]
  )

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-network-monitor-panel="">
      <NetworkEgressCard
        snapshot={snapshot}
        refreshing={refreshing}
        isolationEnabled={isolationEnabled}
        isolationBusy={isolationBusy}
        isolationError={isolationError}
        isolationSetup={
          vmSetup.showCallout ? (
            <ShieldVmSetupCallout
              runtime={vmSetup.runtime}
              progress={vmSetup.progress}
              actionNotice={vmSetup.actionNotice}
              onSetup={() => void vmSetup.setup()}
              onLaunch={() => void vmSetup.launch()}
              onDownload={() => void vmSetup.download()}
              onRedetect={() => void vmSetup.redetect()}
              testId="network-vm"
            />
          ) : null
        }
        memoryReclaim={
          <ShieldVmMemoryReclaimControls
            idPrefix="network"
            autoStop={autoStopVm}
            reclaim={vmMemoryReclaim}
            disabled={isolationBusy}
            onToggle={handleToggleAutoStop}
            onReclaimNow={handleReclaimNow}
          />
        }
        onRefresh={handleRefresh}
        onToggleIsolation={handleToggleIsolation}
      />
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto scrollbar-sleek">
        <div className="border-b border-border pb-1">
          {activeAgents.length > 0 ? (
            <NetworkAgentHealthList agents={activeAgents} />
          ) : (
            <p
              className="px-3 py-3 text-xs leading-5 text-muted-foreground"
              data-network-agent-empty=""
            >
              {t(
                'components.rightSidebar.network.noAgentActivity',
                'No agent has used the network yet. They show up here after a conversation starts.'
              )}
            </p>
          )}
        </div>
        <h3 className="px-3 pt-2.5 pb-1 text-2xs font-medium text-muted-foreground">
          {t('components.rightSidebar.network.recentConnections', '最新连接')}
        </h3>
        <NetworkRecentConnectionList connections={snapshot.recentConnections} />
      </div>
    </div>
  )
}
