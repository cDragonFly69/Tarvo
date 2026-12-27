import { Globe, Shield } from 'lucide-react'
import type { NetworkEgressStatus } from '../../../../../../shared/security/network-monitor-types'
import { cn } from '@/lib/class-names'

const SIGNAL_HEIGHTS = [4, 7, 10, 14] as const

const STATUS_BAR: Record<NetworkEgressStatus, string> = {
  'region-changed': 'bg-amber-500',
  normal: 'bg-emerald-500',
  direct: 'bg-muted-foreground/45',
  offline: 'bg-muted-foreground/35'
}

export function ProxyClientGlyph({
  clientName,
  status
}: {
  clientName: string
  status: NetworkEgressStatus
}): React.JSX.Element {
  const lower = clientName.trim().toLowerCase()
  if (lower.includes('flclash')) {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
        <path
          d="M12.4 2.5C8.5 5.4 6 9.3 6 13.4c0 3.7 2.7 6.6 6.2 6.6 3.5 0 6.1-2.7 6.1-6.3 0-2.6-1.3-5.1-3.3-7.1-.2 1.7-1.1 3-2.3 3.7.4-2.8-.1-5.6-.3-7.8Z"
          fill="#2563eb"
        />
        <path
          d="M12.2 10.6c-1.5 1.3-2.4 2.8-2.4 4.5 0 1.6 1.1 2.9 2.5 2.9 1.5 0 2.6-1.2 2.6-2.8 0-1.6-1-3.2-2.7-4.6Z"
          fill="#60a5fa"
        />
      </svg>
    )
  }
  if (lower.includes('clash') || lower.includes('mihomo')) {
    return <Shield size={17} className="text-sky-600 dark:text-sky-400" aria-hidden />
  }
  const isProxy =
    status !== 'direct' && status !== 'offline' && lower !== '系统直连' && lower.length > 0
  return (
    <Globe
      size={17}
      className={isProxy ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground'}
      aria-hidden
    />
  )
}

export function SignalBars({ status }: { status: NetworkEgressStatus }): React.JSX.Element {
  const color = STATUS_BAR[status]
  return (
    <span
      className="flex h-4 w-4 shrink-0 items-end justify-between"
      data-network-signal-bars=""
      aria-hidden
    >
      {SIGNAL_HEIGHTS.map((height) => (
        <span key={height} className={cn('w-[3px] rounded-[1px]', color)} style={{ height }} />
      ))}
    </span>
  )
}
