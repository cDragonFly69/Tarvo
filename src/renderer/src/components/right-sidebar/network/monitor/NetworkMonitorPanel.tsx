import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { ClaudeGuardApi } from '../../../../../../shared/security/claude-guard-types'
import type {
  NetworkEgress,
  NetworkMonitorApi,
  NetworkMonitorSnapshot
} from '../../../../../../shared/security/network-monitor-types'
import { groupConnectionsByRootDomain, presentNetworkAgents } from './network-monitor-presentation'
import type { ManagedNetworkBridge } from './NetworkStrictProxyBridge'
import { useNetworkStrictProxy } from './use-network-strict-proxy'
import { NetworkActivitySection } from './NetworkActivitySection'
import { NetworkClaudeGuardBanner } from './NetworkClaudeGuardBanner'
import { NetworkClaudeResidueCard } from './NetworkClaudeResidueCard'
import { NetworkDeepAuditCard } from './NetworkDeepAuditCard'
import { NetworkEgressCard } from './NetworkEgressCard'
import { NetworkLeakCheck } from './NetworkLeakCheck'
import { NetworkLiveSparklineProvider } from './NetworkLiveSparkline'
import { NetworkProxyNodePinBar } from './NetworkProxyNodePinBar'
import {
  buildActivityListModel,
  deriveNetworkSidebarState,
  loadNetworkSidebarPreferences,
  saveNetworkSidebarPreferences,
  type NetworkSidebarPreferences
} from './network-monitor-state'
import { NetworkTrafficSeriesStore } from './network-traffic-series'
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
  const [snapshot, setSnapshot] = useState<NetworkMonitorSnapshot>(EMPTY_SNAPSHOT)
  const [lastKnownEgress, setLastKnownEgress] = useState<NetworkEgress | null>(null)
  const [initialLoading, setInitialLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [loadError, setLoadError] = useState(false)
  const [blockedHistoryOpen, setBlockedHistoryOpen] = useState(false)
  const [prefs, setPrefs] = useState<NetworkSidebarPreferences>(() =>
    loadNetworkSidebarPreferences()
  )

  const monitorRef = useRef(resolveMonitorBridge())
  const claudeGuard = useClaudeGuardWatchdog(visible, claudeGuardApi)
  const strictProxy = useNetworkStrictProxy(
    visible,
    managedNetworkApi,
    claudeGuard.proxyGuard?.reason
  )
  const { refreshSettings } = strictProxy
  const requestSeqRef = useRef(0)
  const [trafficStore] = useState(() => new NetworkTrafficSeriesStore())

  useEffect(() => () => trafficStore.clear(), [trafficStore])

  const updatePrefs = useCallback((patch: Partial<NetworkSidebarPreferences>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch }
      saveNetworkSidebarPreferences(next)
      return next
    })
  }, [])

  const applySnapshot = useCallback(
    (next: NetworkMonitorSnapshot | undefined) => {
      if (!next) {
        return
      }
      setLoadError(false)
      setInitialLoading(false)
      setSnapshot(next)
      if (next.egress?.ip && next.egress.status !== 'offline') {
        setLastKnownEgress(next.egress)
      }

      // Feed real 30s time-series store from snapshot counters & initial buckets.
      const sampleAt = next.activitySampledAt || next.updatedAt || Date.now()
      const activeIds = new Set<string>()
      for (const agent of next.agents) {
        const id = `agent:${agent.agent}`
        activeIds.add(id)
        if (agent.activityBuckets?.length) {
          trafficStore.seedFromActivityBuckets(id, agent.activityBuckets, sampleAt)
        }
        trafficStore.recordCumulativeBytes(id, agent.bytesTotal, sampleAt)
      }
      const grouped = groupConnectionsByRootDomain(next.recentConnections)
      for (const conn of grouped) {
        const id = `domain:${conn.agent}:${conn.domain}:${conn.routeType}`
        activeIds.add(id)
        if (conn.activityBuckets?.length) {
          trafficStore.seedFromActivityBuckets(id, conn.activityBuckets, sampleAt)
        }
        if (typeof conn.bytesTotal === 'number') {
          trafficStore.recordCumulativeBytes(id, conn.bytesTotal, sampleAt)
        }
      }
      trafficStore.retainOnly(activeIds)
      trafficStore.notify()
    },
    [trafficStore]
  )

  const resolveCurrentMonitor = useCallback(() => api ?? monitorRef.current, [api])
  const proxyNodePin = useProxyNodePin(resolveCurrentMonitor, applySnapshot)
  const { refresh: refreshProxyController } = proxyNodePin

  useEffect(() => {
    if (!visible) {
      return
    }
    const monitor = api ?? monitorRef.current
    if (!monitor) {
      setInitialLoading(false)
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

    const seq = ++requestSeqRef.current
    setRefreshing(true)
    refreshProxyController(monitor, () => disposed)
    void monitor
      .getNetworkMonitorSnapshot()
      .then((next) => {
        if (!disposed && seq === requestSeqRef.current) {
          applySnapshot(next)
        }
      })
      .catch(() => {
        if (!disposed && seq === requestSeqRef.current) {
          setLoadError(true)
          setInitialLoading(false)
        }
      })
      .then(() => {
        if (disposed || seq !== requestSeqRef.current) {
          return
        }
        return monitor.refreshNetworkEgress().then((next) => {
          if (!disposed && seq === requestSeqRef.current) {
            applySnapshot(next)
          }
        })
      })
      .catch(() => {
        if (!disposed && seq === requestSeqRef.current) {
          setInitialLoading(false)
        }
      })
      .finally(() => {
        if (!disposed && seq === requestSeqRef.current) {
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
      const refreshSeq = ++requestSeqRef.current
      void monitor
        .refreshNetworkEgress()
        .then((next) => {
          if (!disposed && refreshSeq === requestSeqRef.current) {
            applySnapshot(next)
          }
        })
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

  const { refreshProxyGuard } = claudeGuard
  const handleRefresh = useCallback(() => {
    refreshProxyGuard()
    refreshSettings()
    const monitor = api ?? monitorRef.current
    if (!monitor) {
      return
    }
    const seq = ++requestSeqRef.current
    setRefreshing(true)
    refreshProxyController(monitor)
    void monitor
      .refreshNetworkEgress()
      .then((next) => {
        if (seq === requestSeqRef.current) {
          applySnapshot(next)
        }
      })
      .catch(() => {
        if (seq === requestSeqRef.current) {
          setLoadError(true)
        }
      })
      .finally(() => {
        if (seq === requestSeqRef.current) {
          setRefreshing(false)
        }
      })
  }, [api, applySnapshot, refreshProxyController, refreshProxyGuard, refreshSettings])

  const derived = useMemo(
    () =>
      deriveNetworkSidebarState({
        snapshot,
        lastKnownEgress,
        initialLoading,
        strictProxyEnabled: strictProxy.enabled,
        strictProxyUrl: strictProxy.proxyUrl,
        proxyGuard: claudeGuard.proxyGuard,
        alerts: claudeGuard.activeAlerts
      }),
    [
      snapshot,
      lastKnownEgress,
      initialLoading,
      strictProxy.enabled,
      strictProxy.proxyUrl,
      claudeGuard.proxyGuard,
      claudeGuard.activeAlerts
    ]
  )

  const panelAgents = useMemo(
    () => presentNetworkAgents(snapshot.agents, snapshot.recentConnections),
    [snapshot.agents, snapshot.recentConnections]
  )
  const groupedConnections = useMemo(
    () => groupConnectionsByRootDomain(snapshot.recentConnections),
    [snapshot.recentConnections]
  )

  const activityModel = useMemo(
    () =>
      buildActivityListModel({
        agents: panelAgents,
        connections: groupedConnections,
        restrictedApps: derived.restrictedApps,
        sortBy: prefs.sortBy,
        filterBy: prefs.filterBy,
        metricsValid: derived.metricsValid
      }),
    [
      panelAgents,
      groupedConnections,
      derived.restrictedApps,
      prefs.sortBy,
      prefs.filterBy,
      derived.metricsValid
    ]
  )

  const handleAfterDeepOptimize = useCallback(() => {
    strictProxy.refreshSettings()
    handleRefresh()
  }, [strictProxy, handleRefresh])

  const alertBanner = (
    <NetworkClaudeGuardBanner
      onRetryStatus={claudeGuard.guardError ? refreshProxyGuard : undefined}
      alerts={claudeGuard.visibleAlerts}
      proxyGuard={claudeGuard.proxyGuard}
      recheckingProxyGuard={claudeGuard.recheckingProxyGuard}
      clearingBlockedLog={claudeGuard.clearingBlockedLog}
      trustingEgress={claudeGuard.trustingEgress}
      switchingSystemProxy={claudeGuard.switchingSystemProxy}
      externalDetailsOpen={blockedHistoryOpen}
      onExternalDetailsOpenChange={setBlockedHistoryOpen}
      onRecheckProxyGuard={claudeGuard.recheckProxyGuard}
      onClearBlockedLog={claudeGuard.clearBlockedLog}
      onTrustEgress={claudeGuard.trustEgress}
      onSwitchToSystemProxy={claudeGuard.switchToSystemProxy}
      onDismiss={claudeGuard.dismiss}
    />
  )

  return (
    <div
      className="@container flex min-h-0 flex-1 flex-col overflow-hidden bg-[var(--network-surface)]"
      data-network-monitor-panel=""
    >
      <div
        className="min-h-0 flex-1 overflow-y-auto scrollbar-sleek"
        data-network-monitor-scroll=""
      >
        <NetworkEgressCard
          snapshot={snapshot}
          derived={derived}
          refreshing={refreshing}
          showFullIp={prefs.showFullIp}
          onToggleShowFullIp={(showFullIp) => updatePrefs({ showFullIp })}
          showLiveCurves={prefs.showLiveCurves}
          onToggleShowLiveCurves={(showLiveCurves) => updatePrefs({ showLiveCurves })}
          onOpenBlockedHistory={() => setBlockedHistoryOpen(true)}
          alertBanner={alertBanner}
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
          residueCleaner={
            claudeGuard.api ? <NetworkClaudeResidueCard api={claudeGuard.api} /> : null
          }
          onRefresh={handleRefresh}
          onToggleStrictProxy={strictProxy.toggle}
          onSaveStrictProxyUrl={strictProxy.saveUrl}
          onToggleClaudeGuard={strictProxy.toggleClaudeGuard}
        />

        {visible && (
          <>
            <NetworkLeakCheck
              key={derived.effectiveEgress?.ip ?? 'no-egress'}
              proxyUnavailable={derived.connectivity === 'unavailable'}
            />
            <NetworkDeepAuditCard
              api={api}
              proxyUnavailable={derived.connectivity === 'unavailable'}
              onAfterOptimize={handleAfterDeepOptimize}
            />
          </>
        )}

        <NetworkLiveSparklineProvider store={trafficStore} visible={visible}>
          <NetworkActivitySection
            model={activityModel}
            showLiveCurves={prefs.showLiveCurves}
            disconnected={derived.connectivity === 'unavailable'}
            sortBy={prefs.sortBy}
            filterBy={prefs.filterBy}
            onSortChange={(sortBy) => updatePrefs({ sortBy })}
            onFilterChange={(filterBy) => updatePrefs({ filterBy })}
            loadError={loadError}
            onRetry={handleRefresh}
          />
        </NetworkLiveSparklineProvider>

        {footer}
      </div>
    </div>
  )
}
