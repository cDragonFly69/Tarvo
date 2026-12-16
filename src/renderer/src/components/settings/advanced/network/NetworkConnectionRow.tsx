import { useState } from 'react'
import { ChevronRight, Flag, MessageCircle } from 'lucide-react'
import {
  NETWORK_NO_FIXED_REMOTE_HOST,
  type NetworkEntry
} from '../../../../../../shared/network/managed-network'
import { formatBytes } from '../../../../../../shared/text/format-bytes'
import { formatNativeChatDuration } from '../../../../../../shared/native-chat/transcript/turns/native-chat-turn-status'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { useNow } from '@/lib/window-activity/use-now'
import { networkRouteLabel, networkSourceLabel } from './network-connection-presentation'

export type NetworkConnectionDraft = (prompt: string) => boolean

export function NetworkConnectionRow({
  entry,
  onAskAI,
  sidebar = false
}: {
  entry: NetworkEntry
  onAskAI?: NetworkConnectionDraft
  sidebar?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const [open, setOpen] = useState(false)
  const [flagged, setFlagged] = useState(false)
  const [draftAdded, setDraftAdded] = useState<boolean>()
  const now = useNow(2_000, open && entry.state === 'open')
  const unknown = t('settings.managedNetwork.unknown', 'Not reported')
  const route = networkRouteLabel(t, entry)
  const process = entry.processName ?? networkSourceLabel(t, entry.source)
  const destination =
    entry.host === NETWORK_NO_FIXED_REMOTE_HOST
      ? t('settings.managedNetwork.noRemote', 'No fixed remote address')
      : entry.host
  const time = new Date(entry.startedAt).toLocaleTimeString(locale, { hour12: false })
  const sent = entry.bytesSent === null ? unknown : formatBytes(entry.bytesSent)
  const received = entry.bytesReceived === null ? unknown : formatBytes(entry.bytesReceived)
  const metrics = [
    time,
    ...(entry.bytesSent === null ? [] : [`↑ ${sent}`]),
    ...(entry.bytesReceived === null ? [] : [`↓ ${received}`]),
    ...(entry.state === 'failed' ? [t('settings.managedNetwork.failed', 'Failed')] : [])
  ]
  const metadata = [process, ...metrics].join(' · ')
  const evidence = entry.fromCache
    ? t('settings.managedNetwork.cacheEvidence', 'Served from cache; no network route observed.')
    : entry.routeEvidence === 'connection'
      ? t('settings.managedNetwork.connectionEvidence', 'Observed connection')
      : entry.routeEvidence === 'session'
        ? t(
            'settings.managedNetwork.sessionEvidence',
            'Proxy resolution for this request; the actual connection is not confirmed.'
          )
        : t('settings.managedNetwork.routeUnknown', 'Route not reported')
  const timeLabel =
    entry.source === 'system'
      ? t('settings.managedNetwork.firstObserved', 'First observed')
      : t('settings.managedNetwork.started', 'Started')
  const details = [
    { label: t('settings.managedNetwork.domain', 'Domain'), value: destination, mono: true },
    { label: t('settings.managedNetwork.port', 'Port'), value: entry.port, mono: true },
    {
      label: t('settings.managedNetwork.initiator', 'Initiator'),
      value: entry.pid == null ? process : `${process} · PID ${entry.pid}`
    },
    { label: t('settings.managedNetwork.route', 'Route'), value: route },
    ...(!entry.fromCache && entry.proxyEndpoint
      ? [
          {
            label: t('settings.managedNetwork.proxyEndpoint', 'Proxy'),
            value: entry.proxyEndpoint,
            mono: true
          }
        ]
      : []),
    { label: t('settings.managedNetwork.routeEvidence', 'Evidence'), value: evidence },
    ...(!entry.fromCache && entry.routeCandidates?.length
      ? [
          {
            label: t('settings.managedNetwork.routeCandidates', 'Candidates'),
            value: entry.routeCandidates.join('; '),
            mono: true
          }
        ]
      : []),
    { label: timeLabel, value: time },
    {
      label:
        entry.source === 'system'
          ? t('settings.managedNetwork.observedFor', 'Observed for')
          : t('settings.managedNetwork.duration', 'Duration'),
      value: formatNativeChatDuration(((entry.endedAt ?? now) - entry.startedAt) / 1_000)
    },
    {
      label: t('settings.managedNetwork.data', 'Data'),
      value: `↑ ${sent} · ↓ ${received}`
    },
    ...(entry.protocol
      ? [
          {
            label: t('settings.managedNetwork.protocol', 'Protocol'),
            value: [entry.protocol, entry.socketState, entry.networkInterface]
              .filter(Boolean)
              .join(' · ')
          }
        ]
      : []),
    ...(entry.localAddress
      ? [
          {
            label: t('settings.managedNetwork.localAddress', 'Local'),
            value: `${entry.localAddress}${entry.localPort ? `:${entry.localPort}` : ''}`,
            mono: true
          }
        ]
      : [])
  ]
  const flagLabel = flagged
    ? t('settings.managedNetwork.unflag', 'Unmark this connection')
    : t('settings.managedNetwork.flag', 'Mark this connection in this view')
  const badgeVariant = entry.fromCache
    ? 'referenceLabel'
    : entry.route === 'proxy'
      ? 'success'
      : entry.route === 'direct'
        ? 'warning'
        : entry.route === 'blocked'
          ? 'destructive'
          : 'referenceLabel'

  return (
    <li data-network-entry={entry.id}>
      <Collapsible open={open} onOpenChange={setOpen} variant="network">
        <div className="flex items-center">
          <CollapsibleTrigger variant={sidebar ? 'network-sidebar' : 'network'}>
            <span
              aria-hidden
              className={cn(
                'row-span-2 size-1.5 shrink-0 rounded-full',
                entry.state === 'failed' || entry.state === 'blocked'
                  ? 'bg-destructive'
                  : entry.state === 'open' && !entry.fromCache
                    ? 'bg-status-success'
                    : 'bg-muted-foreground/50'
              )}
            />
            <span className={sidebar ? 'contents' : 'min-w-0 flex-1'}>
              <span
                className={cn(
                  'block font-mono text-xs leading-4',
                  sidebar ? 'wrap-anywhere' : 'truncate'
                )}
                title={destination}
              >
                {destination}
              </span>
              <span
                className={cn(
                  'block text-2xs leading-4 text-muted-foreground',
                  sidebar ? 'col-start-2 -col-end-1 row-start-2 wrap-anywhere' : 'truncate'
                )}
                title={metadata}
              >
                {sidebar ? (
                  <>
                    {process}
                    {metrics.map((metric) => (
                      <span key={metric} className="inline-block whitespace-nowrap">
                        {`\u00a0· ${metric}`}
                      </span>
                    ))}
                  </>
                ) : (
                  metadata
                )}
              </span>
            </span>
            <Badge variant={badgeVariant} size="network">
              {route}
            </Badge>
            <ChevronRight
              className="size-3 shrink-0 text-muted-foreground transition-transform duration-150 group-data-[state=open]/disclosure:rotate-90 motion-reduce:transition-none"
              aria-hidden
            />
          </CollapsibleTrigger>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="network-flag"
                size="icon-xs"
                aria-label={flagLabel}
                aria-pressed={flagged}
                onClick={() => setFlagged((value) => !value)}
              >
                <Flag className={cn('size-3.5', flagged && 'fill-current')} />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={4}>
              {flagLabel}
            </TooltipContent>
          </Tooltip>
        </div>
        <CollapsibleContent animation="height">
          <div className="space-y-2 px-5 pt-1.5 pb-2.5 text-xs">
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 leading-4">
              {details.map(({ label, value, mono }) => (
                <div key={label} className="contents">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className={cn('min-w-0 wrap-anywhere', mono && 'font-mono')}>{value}</dd>
                </div>
              ))}
            </dl>
            {entry.routeError && (
              <p className="wrap-anywhere text-destructive">{entry.routeError}</p>
            )}
            {entry.error && <p className="wrap-anywhere text-destructive">{entry.error}</p>}
            {sidebar && (
              <div className="space-y-1.5 pt-1">
                <Button
                  variant="outline"
                  size="xs"
                  disabled={!onAskAI}
                  onClick={() => {
                    const prompt = [
                      t(
                        'settings.managedNetwork.explainConnection',
                        'Explain what this network connection is used for and its reported route.'
                      ),
                      ...details.map(({ label, value }) => `${label}: ${value}`),
                      ...(entry.routeError ? [entry.routeError] : []),
                      ...(entry.error ? [entry.error] : [])
                    ].join('\n')
                    setDraftAdded(onAskAI?.(prompt) ?? false)
                  }}
                >
                  <MessageCircle aria-hidden />
                  {t('settings.managedNetwork.askAI', 'Ask AI about this')}
                </Button>
                {!onAskAI && (
                  <p className="text-2xs text-muted-foreground">
                    {t(
                      'settings.managedNetwork.openChatForDraft',
                      'Open a chat to add this connection to its draft.'
                    )}
                  </p>
                )}
                {draftAdded !== undefined && (
                  <p
                    role="status"
                    className={cn(
                      'text-2xs',
                      draftAdded ? 'text-muted-foreground' : 'text-destructive'
                    )}
                  >
                    {draftAdded
                      ? t('settings.managedNetwork.draftAdded', 'Added to the draft; not sent.')
                      : t(
                          'settings.managedNetwork.draftUnavailable',
                          'The chat is no longer available. Open it and try again.'
                        )}
                  </p>
                )}
              </div>
            )}
          </div>
        </CollapsibleContent>
      </Collapsible>
    </li>
  )
}
