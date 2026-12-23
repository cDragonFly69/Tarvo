import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  NetworkMonitorApi,
  NetworkMonitorSnapshot
} from '../../../../../../shared/security/network-monitor-types'
import type { ShieldApi } from '../../../../../../shared/security/shield-types'
import { useTranslate } from '@/i18n/use-translate'
import {
  readIsolationEnabled,
  readIsolationBridge,
  writeIsolationEnabled
} from './NetworkIsolationBridge'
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

function resolveBridge(): {
  monitor: NetworkMonitorApi | undefined
  isolation: ShieldApi | undefined
} {
  const api = (window as { api?: { networkMonitor?: NetworkMonitorApi; shield?: ShieldApi } }).api
  return { monitor: api?.networkMonitor, isolation: readIsolationBridge() }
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
    const isolation = readIsolationBridge()
    if (!isolation) {
      return
    }
    let cancelled = false
    void readIsolationEnabled(isolation)
      .then((enabled) => {
        if (!cancelled) {
          setIsolationEnabled(enabled)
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
    const isolation = readIsolationBridge()
    if (!isolation) {
      return
    }
    setIsolationBusy(true)
    setIsolationError(null)
    // Flip the switch immediately; the store's saved value settles it when the write answers.
    setIsolationEnabled(enabled)
    void writeIsolationEnabled(isolation, enabled)
      .then((result) => {
        setIsolationEnabled(result.enabled)
        setIsolationError(result.ok ? null : '设置没有保存成功，请重试')
      })
      .catch(() => {
        setIsolationEnabled(!enabled)
        setIsolationError('设置没有保存成功，请重试')
      })
      .finally(() => setIsolationBusy(false))
  }, [])

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-network-monitor-panel="">
      <NetworkEgressCard
        snapshot={snapshot}
        refreshing={refreshing}
        isolationEnabled={isolationEnabled}
        isolationBusy={isolationBusy}
        isolationError={isolationError}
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
