import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  NetworkMonitorApi,
  NetworkMonitorSnapshot
} from '../../../../../../shared/security/network-monitor-types'
import { useTranslate } from '@/i18n/use-translate'
import { NetworkAgentHealthList } from './NetworkAgentHealthList'
import { NetworkEgressCard } from './NetworkEgressCard'
import { NetworkRecentConnectionList } from './NetworkRecentConnectionList'

const EMPTY_SNAPSHOT: NetworkMonitorSnapshot = {
  proxyClientName: '系统直连',
  egress: null,
  totals: { blocked: 0, direct: 0 },
  agents: [],
  recentConnections: [],
  updatedAt: 0
}

type IsolationBridge = {
  getSnapshot: () => Promise<{ settings: { isolationTier: string; enabled?: boolean } }>
  updateSettings: (patch: { isolationTier: string; enabled: boolean }) => Promise<unknown>
}

function resolveBridge(): {
  monitor: NetworkMonitorApi | undefined
  isolation: IsolationBridge | undefined
} {
  const api = (window as { api?: { networkMonitor?: NetworkMonitorApi; shield?: IsolationBridge } })
    .api
  return {
    monitor: api?.networkMonitor,
    isolation: api?.shield?.getSnapshot ? api.shield : undefined
  }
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
  const bridgeRef = useRef(resolveBridge())

  const applySnapshot = useCallback((next: NetworkMonitorSnapshot | undefined) => {
    if (next) {
      setSnapshot(next)
    }
  }, [])

  useEffect(() => {
    if (!visible) {
      return
    }
    const monitor = api ?? bridgeRef.current.monitor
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
    const isolation = bridgeRef.current.isolation
    if (!isolation) {
      return
    }
    let cancelled = false
    void isolation
      .getSnapshot()
      .then((snap) => {
        if (!cancelled) {
          setIsolationEnabled(
            snap.settings.isolationTier === 'vm-isolation' && snap.settings.enabled !== false
          )
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [visible])

  const handleRefresh = useCallback(() => {
    const monitor = api ?? bridgeRef.current.monitor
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

  const handleToggleIsolation = useCallback((enabled: boolean) => {
    const isolation = bridgeRef.current.isolation
    if (!isolation) {
      return
    }
    setIsolationBusy(true)
    void isolation
      .updateSettings(
        enabled
          ? { enabled: true, isolationTier: 'vm-isolation' }
          : { enabled: false, isolationTier: 'off' }
      )
      .then(() => setIsolationEnabled(enabled))
      .catch(() => {})
      .finally(() => setIsolationBusy(false))
  }, [])

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-network-monitor-panel="">
      <NetworkEgressCard
        snapshot={snapshot}
        refreshing={refreshing}
        isolationEnabled={isolationEnabled}
        isolationBusy={isolationBusy}
        onRefresh={handleRefresh}
        onToggleIsolation={handleToggleIsolation}
      />
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <div className="border-b border-border pb-1">
          <NetworkAgentHealthList agents={snapshot.agents} />
        </div>
        <h3 className="px-3 pt-2.5 pb-1 text-2xs font-medium text-muted-foreground">
          {t('components.rightSidebar.network.recentConnections', '最新连接')}
        </h3>
        <NetworkRecentConnectionList connections={snapshot.recentConnections} />
      </div>
    </div>
  )
}
