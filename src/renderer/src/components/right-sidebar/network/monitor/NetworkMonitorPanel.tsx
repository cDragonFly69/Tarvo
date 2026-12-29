import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { ClaudeGuardApi } from '../../../../../../shared/security/claude-guard-types'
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
import { groupConnectionsByRootDomain, presentNetworkAgents } from './network-monitor-presentation'
import {
  isSharedIsolationEnabled,
  notifyShieldSnapshotSync,
  showShieldEnvironmentSwitchToast,
  subscribeShieldSnapshotSync
} from '../../../native-chat/composer/shield/shield-snapshot-sync'
import { readIsolationBridge, writeIsolationEnabled } from './NetworkIsolationBridge'
import type { ManagedNetworkBridge } from './NetworkStrictProxyBridge'
import { useNetworkStrictProxy } from './use-network-strict-proxy'
import { ShieldVmMemoryReclaimControls } from '../../../native-chat/composer/shield/ShieldVmMemoryReclaimControls'
import { ShieldVmSetupCallout } from '../../../native-chat/composer/shield/ShieldVmSetupCallout'
import { NetworkActivityTimeline } from './NetworkActivitySparkline'
import { NetworkLeakCheck } from './NetworkLeakCheck'
import { NetworkAgentHealthList } from './NetworkAgentHealthList'
import { NetworkClaudeGuardBanner } from './NetworkClaudeGuardBanner'
import { NetworkClaudeResidueCard } from './NetworkClaudeResidueCard'
import { NetworkEgressCard } from './NetworkEgressCard'
import { NetworkProxyNodePinBar } from './NetworkProxyNodePinBar'
import { NetworkRecentConnectionList } from './NetworkRecentConnectionList'
import { useClaudeGuardWatchdog } from './use-claude-guard-watchdog'
import { useNetworkVmSetup, vmRuntimeFromShieldSync } from './use-network-vm-setup'
import { useProxyNodePin } from './use-proxy-node-pin'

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
  managedNetworkApi,
  claudeGuardApi,
  visible,
  footer
}: {
  api?: NetworkMonitorApi
  managedNetworkApi?: ManagedNetworkBridge
  claudeGuardApi?: ClaudeGuardApi
  visible: boolean
  footer?: ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  const [snapshot, setSnapshot] = useState<NetworkMonitorSnapshot>(EMPTY_SNAPSHOT)
  const [refreshing, setRefreshing] = useState(false)
  const [isolationEnabled, setIsolationEnabled] = useState(false)
  const [isolationBusy, setIsolationBusy] = useState(false)
  const [isolationError, setIsolationError] = useState<string | null>(null)
  const strictProxy = useNetworkStrictProxy(visible, managedNetworkApi)
  const [autoStopVm, setAutoStopVm] = useState(true)
  const [vmMemoryReclaim, setVmMemoryReclaim] =
    useState<ShieldVmMemoryReclaim>(IDLE_VM_MEMORY_RECLAIM)
  const vmSetup = useNetworkVmSetup(isolationEnabled)
  const { prepareAfterEnable, applyRuntimeFromSnapshot } = vmSetup
  const monitorRef = useRef(resolveMonitorBridge())
  const claudeGuard = useClaudeGuardWatchdog(visible, claudeGuardApi)
  // Bumped by every user toggle so a slow initial read can never roll back the click.
  const isolationGeneration = useRef(0)

  const applySnapshot = useCallback((next: NetworkMonitorSnapshot | undefined) => {
    if (next) {
      setSnapshot(next)
    }
  }, [])

  const resolveCurrentMonitor = useCallback(() => api ?? monitorRef.current, [api])
  const proxyNodePin = useProxyNodePin(resolveCurrentMonitor, applySnapshot)
  const { refresh: refreshProxyController } = proxyNodePin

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
      if (disposed || unsubscribe) {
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
    if (document.visibilityState !== 'hidden' && document.hasFocus()) {
      subscribe()
    }
    setRefreshing(true)
    refreshProxyController(monitor, () => disposed)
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
      refreshProxyController(monitor, () => disposed)
      void monitor
        .refreshNetworkEgress()
        .then((next) => !disposed && applySnapshot(next))
        .catch(() => {})
    }
    const onBlur = (): void => {
      unsubscribeAll()
    }
    const onFocus = (): void => {
      if (document.visibilityState === 'hidden') {
        return
      }
      subscribe()
    }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('blur', onBlur)
    window.addEventListener('focus', onFocus)
    return () => {
      disposed = true
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('focus', onFocus)
      unsubscribeAll()
    }
  }, [visible, api, applySnapshot, refreshProxyController])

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
    refreshProxyController(monitor)
    void monitor
      .refreshNetworkEgress()
      .then((next) => applySnapshot(next))
      .catch(() => {})
      .finally(() => setRefreshing(false))
  }, [api, applySnapshot, refreshProxyController])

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

  // Derived here, not inside a store selector: filtering/grouping allocates a new array.
  const panelAgents = useMemo(
    () => presentNetworkAgents(snapshot.agents, snapshot.recentConnections),
    [snapshot.agents, snapshot.recentConnections]
  )
  const groupedConnections = useMemo(
    () => groupConnectionsByRootDomain(snapshot.recentConnections),
    [snapshot.recentConnections]
  )

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden" data-network-monitor-panel="">
      <NetworkClaudeGuardBanner
        alerts={claudeGuard.visibleAlerts}
        proxyGuard={claudeGuard.proxyGuard}
        recheckingProxyGuard={claudeGuard.recheckingProxyGuard}
        clearingBlockedLog={claudeGuard.clearingBlockedLog}
        trustingEgress={claudeGuard.trustingEgress}
        switchingSystemProxy={claudeGuard.switchingSystemProxy}
        onRecheckProxyGuard={claudeGuard.recheckProxyGuard}
        onClearBlockedLog={claudeGuard.clearBlockedLog}
        onTrustEgress={claudeGuard.trustEgress}
        onSwitchToSystemProxy={claudeGuard.switchToSystemProxy}
        onDismiss={claudeGuard.dismiss}
      />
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
        memoryReclaimState={vmMemoryReclaim}
        strictProxyEnabled={strictProxy.enabled}
        strictProxyUrl={strictProxy.proxyUrl}
        strictProxyBusy={strictProxy.busy}
        strictProxyError={strictProxy.error}
        claudeGuardEnabled={strictProxy.claudeGuardEnabled}
        claudeGuardBusy={strictProxy.claudeGuardBusy}
        claudeGuardError={strictProxy.claudeGuardError}
        proxyNodePinBar={
          <NetworkProxyNodePinBar
            state={proxyNodePin.state}
            busy={proxyNodePin.busy}
            error={proxyNodePin.error}
            onPinCurrent={() => proxyNodePin.runAction({})}
            onSelectNode={(node) => proxyNodePin.runAction({ node })}
            onRestoreOriginal={() => proxyNodePin.runAction({ restore: true })}
          />
        }
        residueCleaner={claudeGuard.api ? <NetworkClaudeResidueCard api={claudeGuard.api} /> : null}
        onRefresh={handleRefresh}
        onToggleIsolation={handleToggleIsolation}
        onToggleStrictProxy={strictProxy.toggle}
        onSaveStrictProxyUrl={strictProxy.saveUrl}
        onToggleClaudeGuard={strictProxy.toggleClaudeGuard}
      />
      <div
        className="@container min-h-0 flex-1 overflow-y-auto scrollbar-sleek"
        data-network-monitor-scroll=""
      >
        {visible && <NetworkLeakCheck key={snapshot.egress?.ip} />}
        <div
          className="network-service-grid border-t border-border px-3.5 pt-3 pb-1 text-2xs font-medium text-muted-foreground"
          data-network-list-header=""
        >
          <span className="col-span-2">
            {t('components.rightSidebar.network.colService', 'Service')}
          </span>
          <span className="text-center">
            {t('components.rightSidebar.network.colLive', 'Live')}
          </span>
          <span className="text-right">
            {t('components.rightSidebar.network.colResponse', 'Latency')}
          </span>
        </div>
        <NetworkActivityTimeline visible={visible} sampledAt={snapshot.activitySampledAt}>
          <NetworkAgentHealthList agents={panelAgents} />
          <NetworkRecentConnectionList connections={groupedConnections} />
        </NetworkActivityTimeline>
        {footer}
      </div>
    </div>
  )
}
