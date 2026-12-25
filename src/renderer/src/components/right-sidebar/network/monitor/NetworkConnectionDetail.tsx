import { Check, Copy } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { NetworkRecentConnection } from '../../../../../../shared/security/network-monitor-types'
import { cn } from '@/lib/class-names'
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
  const rows: DetailRow[] = [
    { label: '归属智能体', value: NETWORK_AGENT_LABELS[connection.agent] },
    {
      label: '路由方式',
      value: NETWORK_ROUTE_LABELS[connection.routeType],
      tone: ROUTE_TONE[connection.routeType]
    },
    { label: '出口地区', value: formatRegionWithCode(connection.countryCode) },
    { label: '请求次数', value: `×${connection.count}` },
    {
      label: '流量',
      value: bytes > 0 ? formatTrafficBytes(bytes) : '还没有采到流量'
    },
    {
      label: '最近连接',
      value: `${formatConnectionMoment(connection.lastSeenAt)} · ${formatConnectionClock(connection.lastSeenAt)}`
    },
    ...(connection.subdomains && connection.subdomains.length > 1
      ? [{ label: '包含子域名', value: connection.subdomains.join('、') }]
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
          aria-label={copied ? '已复制域名' : '复制域名'}
          data-network-copy-domain=""
          className={cn(
            'flex h-5 shrink-0 items-center gap-1 rounded px-1.5 text-3xs font-medium transition-colors',
            'text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            copied && 'text-status-success'
          )}
        >
          {copied ? <Check size={11} aria-hidden /> : <Copy size={11} aria-hidden />}
          {copied ? '已复制' : '复制域名'}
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
