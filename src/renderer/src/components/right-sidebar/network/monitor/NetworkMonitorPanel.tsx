import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { ClaudeGuardApi } from '../../../../../../shared/security/claude-guard-types'
import type {
  NetworkMonitorApi,
  NetworkMonitorSnapshot
} from '../../../../../../shared/security/network-monitor-types'
import { useTranslate } from '@/i18n/use-translate'
import { groupConnectionsByRootDomain, presentNetworkAgents } from './network-monitor-presentation'
import type { ManagedNetworkBridge } from './NetworkStrictProxyBridge'
import { useNetworkStrictProxy } from './use-network-strict-proxy'
import { NetworkActivityTimeline } from './NetworkActivitySparkline'
import { NetworkLeakCheck } from './NetworkLeakCheck'
import { NetworkAgentHealthList } from './NetworkAgentHealthList'
import { NetworkClaudeGuardBanner } from './NetworkClaudeGuardBanner'
import { NetworkClaudeResidueCard } from './NetworkClaudeResidueCard'
import { NetworkEgressCard } from './NetworkEgressCard'
import { NetworkProxyNodePinBar } from './NetworkProxyNodePinBar'
import { NetworkRecentConnectionList } from './NetworkRecentConnectionList'
import { useClaudeGuardWatchdog } from './use-claude-guard-watchdog'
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
  const strictProxy = useNetworkStrictProxy(visible, managedNetworkApi)
  const monitorRef = useRef(resolveMonitorBridge())
  const claudeGuard = useClaudeGuardWatchdog(visible, claudeGuardApi)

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
