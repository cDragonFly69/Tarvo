import { useEffect, useRef, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import {
  NETWORK_NO_FIXED_REMOTE_HOST,
  type NetworkScope,
  type NetworkSnapshot
} from '../../../../../../shared/network/managed-network'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/class-names'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { useTranslate } from '@/i18n/use-translate'
import { NetworkConnectionRow, type NetworkConnectionDraft } from './NetworkConnectionRow'
import { networkSourceLabel } from './network-connection-presentation'

const REFRESH_DELAY_MS = 2_000
export type GetNetworkConnections = (scope: NetworkScope) => Promise<NetworkSnapshot>

function isLoopbackHost(host: string): boolean {
  const normalized = host
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '')
  return (
    normalized === 'localhost' ||
    normalized.endsWith('.localhost') ||
    normalized.startsWith('127.') ||
    normalized === '::1'
  )
}

export function ManagedNetworkConnections({
  getConnections,
  appearance = 'settings',
  onAskAI
}: {
  getConnections: GetNetworkConnections
  appearance?: 'settings' | 'sidebar'
  onAskAI?: NetworkConnectionDraft
}): React.JSX.Element {
  const t = useTranslate()
  const sidebar = appearance === 'sidebar'
  const systemSupported = window.api.platform.get().platform === 'darwin'
  const [scope, setScope] = useState<NetworkScope>(systemSupported ? 'computer' : 'managed')
  if (sidebar) {
    return (
      <ConnectionList scope="managed" getConnections={getConnections} sidebar onAskAI={onAskAI} />
    )
  }
  return (
    <Tabs
      value={scope}
      onValueChange={(value) => {
        if (value === 'computer' || value === 'managed') {
          setScope(value)
        }
      }}
      className="mb-4"
    >
      <TabsList size="sm" aria-label={t('settings.managedNetwork.scope', 'Connection scope')}>
        <TabsTrigger value="computer" disabled={!systemSupported}>
          {t('settings.managedNetwork.computer', 'This computer')}
        </TabsTrigger>
        <TabsTrigger value="managed">
          {t('settings.managedNetwork.managed', 'Tavro connections')}
        </TabsTrigger>
      </TabsList>
      <TabsContent value={scope} key={scope}>
        <p className="mb-2 text-settings-detail text-muted-foreground">
          {scope === 'computer'
            ? t(
                'settings.managedNetwork.computerHelp',
                'Current macOS TCP and UDP sockets, owning processes and cumulative bytes. The system does not report proxy routes; UDP sockets may have no fixed remote peer.'
              )
            : t(
                'settings.managedNetwork.managedHelp',
                'This desktop’s Tavro app, built-in browser and executors connected through its proxy. Other programs and remote-host traffic may be absent.'
              )}
        </p>
        {!systemSupported && (
          <p className="mb-2 text-settings-detail text-muted-foreground">
            {t(
              'settings.managedNetwork.systemUnsupported',
              'System connection sampling is available on macOS.'
            )}
          </p>
        )}
        <ConnectionList scope={scope} getConnections={getConnections} sidebar={false} />
      </TabsContent>
    </Tabs>
  )
}

function ConnectionList({
  scope,
  getConnections,
  sidebar,
  onAskAI
}: {
  scope: NetworkScope
  getConnections: GetNetworkConnections
  sidebar: boolean
  onAskAI?: NetworkConnectionDraft
}): React.JSX.Element {
  const t = useTranslate()
  const [snapshot, setSnapshot] = useState<NetworkSnapshot>()
  const [filter, setFilter] = useState('')
  const [error, setError] = useState<string>()
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let current = true
    let visible = false
    let pending = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const canRefresh = (): boolean => current && visible && !document.hidden
    const refresh = (): void => {
      if (!canRefresh() || pending) {
        return
      }
      pending = true
      void Promise.resolve()
        .then(() => getConnections(scope))
        .then((result) => {
          if (canRefresh()) {
            setSnapshot(result)
            setError(undefined)
          }
        })
        .catch((reason: unknown) => {
          if (canRefresh()) {
            setError(String(reason))
          }
        })
        .finally(() => {
          pending = false
          if (canRefresh()) {
            timer = setTimeout(refresh, REFRESH_DELAY_MS)
          }
        })
    }
    const onVisibility = (): void => {
      clearTimeout(timer)
      if (canRefresh()) {
        void refresh()
      }
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry?.isIntersecting ?? false
      onVisibility()
    })
    if (listRef.current) {
      observer.observe(listRef.current)
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      current = false
      clearTimeout(timer)
      observer.disconnect()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [getConnections, scope])

  const query = filter.trim().toLowerCase()
  const isFiltering = query !== ''
  const entries =
    snapshot?.entries.filter((entry) => {
      if (sidebar && isLoopbackHost(entry.host)) {
        return false
      }
      return [
        entry.host,
        entry.port,
        entry.processName,
        entry.pid,
        entry.localAddress,
        entry.proxyEndpoint,
        networkSourceLabel(t, entry.source)
      ].some((value) =>
        String(value ?? '')
          .toLowerCase()
          .includes(query)
      )
    }) ?? []
  const noRemoteEntries =
    scope === 'computer'
      ? entries.filter((entry) => entry.host === NETWORK_NO_FIXED_REMOTE_HOST)
      : []
  const addressedEntries =
    scope === 'computer'
      ? entries.filter((entry) => entry.host !== NETWORK_NO_FIXED_REMOTE_HOST)
      : entries
  const filterLabel = t('settings.managedNetwork.filter', 'Filter by application, PID or address')
  const noRemoteLabel = t('settings.managedNetwork.noRemote', 'No fixed remote address')
  const emptyMessage = isFiltering
    ? t('settings.managedNetwork.empty', 'No matching connections.')
    : scope === 'managed'
      ? t(
          'settings.managedNetwork.emptyManaged',
          'No Tavro connections have been recorded on this desktop.'
        )
      : t('settings.managedNetwork.emptyComputer', 'The system reported no network sockets.')
  return (
    <div
      ref={listRef}
      className={sidebar ? 'flex min-h-0 min-w-0 flex-1 flex-col px-1.5 pb-1.5' : 'space-y-2'}
    >
      {!sidebar && (
        <Input
          aria-label={filterLabel}
          placeholder={filterLabel}
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
        />
      )}
      {error && (
        <p
          role="alert"
          className={cn(
            'break-words text-settings-detail text-destructive',
            sidebar && 'px-1.5 py-2'
          )}
        >
          {error}
        </p>
      )}
      {snapshot && snapshot.totalEntries > snapshot.entries.length && (
        <p className={cn('text-settings-detail text-muted-foreground', sidebar && 'px-1.5 py-2')}>
          {t(
            'settings.managedNetwork.limited',
            'Showing {{shown}} of {{total}} sampled connections.',
            {
              shown: snapshot.entries.length,
              total: snapshot.totalEntries
            }
          )}
        </p>
      )}
      {entries.length > 0 ? (
        <ul
          aria-label={t('settings.managedNetwork.connections', 'Network connections')}
          className={cn(
            'scrollbar-sleek min-h-0 overflow-y-auto',
            sidebar ? 'flex-1' : 'max-h-80 divide-y divide-border'
          )}
        >
          {addressedEntries.map((entry) => (
            <NetworkConnectionRow
              key={entry.id}
              entry={entry}
              sidebar={sidebar}
              onAskAI={onAskAI}
            />
          ))}
          {noRemoteEntries.length > 0 && (
            <li>
              <Collapsible key={isFiltering ? 'filtered' : 'all'} defaultOpen={isFiltering}>
                <CollapsibleTrigger variant="summary" className="my-1">
                  <span>
                    {noRemoteLabel} ({noRemoteEntries.length})
                  </span>
                  <ChevronRight
                    className="size-4 shrink-0 transition-transform duration-150 motion-reduce:transition-none group-data-[state=open]:rotate-90"
                    aria-hidden
                  />
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <ul aria-label={noRemoteLabel} className="mt-1 space-y-1">
                    {noRemoteEntries.map((entry) => (
                      <NetworkConnectionRow key={entry.id} entry={entry} />
                    ))}
                  </ul>
                </CollapsibleContent>
              </Collapsible>
            </li>
          )}
        </ul>
      ) : !error ? (
        <p
          role="status"
          className={cn('text-settings-detail text-muted-foreground', sidebar && 'px-1.5 py-2')}
        >
          {snapshot
            ? emptyMessage
            : t('settings.managedNetwork.sampling', 'Reading network connections…')}
        </p>
      ) : null}
    </div>
  )
}
