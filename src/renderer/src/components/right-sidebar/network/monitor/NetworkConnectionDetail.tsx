import { Check, Copy } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { classifyClaudeTelemetryCategory } from '../../../../../../shared/network/claude-telemetry-hosts'
import type { NetworkRecentConnection } from '../../../../../../shared/security/network-monitor-types'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { telemetryCategoryLabel } from './NetworkClaudeGuardControl'
import {
  formatConnectionClock,
  formatConnectionMoment,
  formatRegionWithCode,
  formatTrafficBytes,
  NETWORK_AGENT_LABELS,
  NETWORK_ROUTE_LABELS
} from './network-monitor-format'

type DetailRow = { label: string; value: string; tone?: 'success' | 'warning' | 'danger' }

const ROUTE_TONE: Record<NetworkRecentConnection['routeType'], DetailRow['tone']> = {
  proxied: 'success',
  direct: 'warning',
  blocked: 'danger'
}

async function writeDomainToClipboard(domain: string): Promise<void> {
  try {
    await window.api?.ui?.writeClipboardText?.(domain)
    return
  } catch {
    // Fall through to the web clipboard when the bridge is absent or refused.
  }
  await navigator.clipboard?.writeText(domain)
}

export function NetworkConnectionDetail({
  connection
}: {
  connection: NetworkRecentConnection
}): React.JSX.Element {
  const t = useTranslate()
  const [copied, setCopied] = useState(false)
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(
    () => () => {
      if (copiedTimer.current) {
        clearTimeout(copiedTimer.current)
      }
    },
    []
  )

  const primaryDomain =
    connection.subdomains?.length === 1 ? connection.subdomains[0]! : connection.domain

  const handleCopy = (): void => {
    void writeDomainToClipboard(primaryDomain)
      .then(() => {
        setCopied(true)
        if (copiedTimer.current) {
          clearTimeout(copiedTimer.current)
        }
        copiedTimer.current = setTimeout(() => setCopied(false), 1600)
      })
      .catch(() => {})
  }

  const bytes = connection.bytesTotal ?? 0
  const telemetryCategory =
    connection.routeType === 'blocked' ? classifyClaudeTelemetryCategory(connection.domain) : null
  const rows: DetailRow[] = [
    {
      label: t('components.rightSidebar.network.connectionAgent', 'Agent'),
      value: NETWORK_AGENT_LABELS[connection.agent]
    },
    {
      label: t('components.rightSidebar.network.connectionRoute', 'Route'),
      value: NETWORK_ROUTE_LABELS[connection.routeType],
      tone: ROUTE_TONE[connection.routeType]
    },
    ...(telemetryCategory
      ? [
          {
            label: t('components.rightSidebar.network.connectionBlockPolicy', 'Block policy'),
            value: t(
              'components.rightSidebar.network.connectionTelemetryBlackhole',
              'Telemetry blackhole (403) · {{category}}',
              { category: telemetryCategoryLabel(telemetryCategory, t) }
            ),
            tone: 'danger' as const
          }
        ]
      : []),
    {
      label: t('components.rightSidebar.network.connectionRegion', 'Exit region'),
      value: formatRegionWithCode(connection.countryCode)
    },
    {
      label: t('components.rightSidebar.network.connectionRequests', 'Requests'),
      value: `×${connection.count}`
    },
    {
      label: t('components.rightSidebar.network.connectionTraffic', 'Traffic'),
      value:
        bytes > 0
          ? formatTrafficBytes(bytes)
          : t('components.rightSidebar.network.connectionNoTraffic', 'No traffic recorded yet')
    },
    {
      label: t('components.rightSidebar.network.connectionLastSeen', 'Last seen'),
      value: `${formatConnectionMoment(connection.lastSeenAt)} · ${formatConnectionClock(connection.lastSeenAt)}`
    },
    ...(connection.subdomains && connection.subdomains.length > 1
      ? [
          {
            label: t('components.rightSidebar.network.connectionSubdomains', 'Subdomains'),
            value: connection.subdomains.join('、')
          }
        ]
      : [])
  ]

  return (
    <div
      className="ml-1.5 flex flex-col gap-1.5 border-l-2 border-border/70 py-1 pl-2.5 pr-1"
      data-network-connection-detail=""
    >
      <div className="flex items-start gap-1.5">
        <span className="min-w-0 flex-1 break-all font-mono text-2xs leading-4 text-foreground select-text">
          {primaryDomain}
        </span>
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation()
            handleCopy()
          }}
          aria-label={
            copied
              ? t('components.rightSidebar.network.domainCopied', 'Domain copied')
              : t('components.rightSidebar.network.copyDomain', 'Copy domain')
          }
          data-network-copy-domain=""
          className={cn(
            'flex h-5 shrink-0 items-center gap-1 rounded px-1.5 text-3xs font-medium transition-colors',
            'text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            copied && 'text-status-success'
          )}
        >
          {copied ? <Check size={11} aria-hidden /> : <Copy size={11} aria-hidden />}
          {copied
            ? t('components.rightSidebar.network.copied', 'Copied')
            : t('components.rightSidebar.network.copyDomain', 'Copy domain')}
        </button>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-1 text-2xs">
        {rows.map((row) => (
          <div key={row.label} className="contents">
            <dt className="text-muted-foreground">{row.label}</dt>
            <dd
              className={cn(
                'min-w-0 break-all text-foreground',
                row.tone === 'success' && 'text-status-success',
                row.tone === 'warning' && 'text-status-warning',
                row.tone === 'danger' && 'text-destructive'
              )}
            >
              {row.value}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
