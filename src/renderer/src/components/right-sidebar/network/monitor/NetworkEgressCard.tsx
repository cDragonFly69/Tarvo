import { ChevronDown, RefreshCw, Shield } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import type { NetworkMonitorSnapshot } from '../../../../../../shared/security/network-monitor-types'
import { cn } from '@/lib/class-names'

export function NetworkEgressCard({
  snapshot,
  refreshing,
  isolationEnabled,
  isolationBusy,
  isolationError,
  isolationSetup,
  memoryReclaim,
  onRefresh,
  onToggleIsolation
}: {
  snapshot: NetworkMonitorSnapshot
  refreshing: boolean
  isolationEnabled: boolean
  isolationBusy?: boolean
  isolationError?: string | null
  isolationSetup?: ReactNode
  memoryReclaim?: ReactNode
  onRefresh: () => void
  onToggleIsolation: (enabled: boolean) => void
}): React.JSX.Element {
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const { egress, totals, proxyClientName } = snapshot
  const proxyLabel = egress ? proxyClientName : '系统直连'
  return (
    <header
      className="flex flex-col gap-2 border-b border-border px-3 py-3"
      data-network-egress-card=""
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-foreground">
          <Shield size={14} className="shrink-0 text-muted-foreground" aria-hidden />
          <span className="truncate">{proxyLabel}</span>
        </span>
        <span className="flex shrink-0 items-center gap-2 text-2xs tabular-nums">
          <span className="flex items-center gap-1 text-muted-foreground">
            <span
              aria-hidden
              className={cn(
                'size-1.5 rounded-full',
                totals.blocked > 0 ? 'bg-destructive' : 'bg-muted-foreground/40'
              )}
            />
            {totals.blocked} 拦截
          </span>
          <span className="flex items-center gap-1 text-muted-foreground">
            <span
              aria-hidden
              className={cn(
                'size-1.5 rounded-full',
                totals.direct > 0 ? 'bg-status-warning' : 'bg-muted-foreground/40'
              )}
            />
            {totals.direct} 直连
          </span>
        </span>
      </div>
      <button
        type="button"
        onClick={onRefresh}
        disabled={refreshing}
        title="点击刷新出口体检"
        className="flex items-center justify-between gap-2 rounded-md text-left text-2xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-70"
      >
        <span className="truncate font-mono tabular-nums" data-network-egress-line="">
          {egress
            ? `${egress.ip} · ${egress.countryName} · ${egress.ipTypeLabel} · 评分 ${egress.grade}`
            : '还没有检测到出口，点击刷新'}
        </span>
        <RefreshCw size={11} className={cn('shrink-0', refreshing && 'animate-spin')} aria-hidden />
      </button>
      <div className="flex flex-col gap-1.5">
        <button
          type="button"
          onClick={() => setAdvancedOpen((open) => !open)}
          aria-expanded={advancedOpen}
          className="flex w-fit items-center gap-1 text-3xs text-muted-foreground/80 transition-colors hover:text-foreground"
        >
          <ChevronDown
            size={11}
            className={cn('transition-transform', advancedOpen && 'rotate-180')}
            aria-hidden
          />
          高级隔离设置
        </button>
        {advancedOpen && (
          <div className="flex flex-col gap-1">
            <label
              className={cn(
                'flex items-center justify-between gap-2 rounded-md bg-muted/50 px-2 py-1.5 text-2xs text-foreground',
                isolationBusy ? 'cursor-progress opacity-80' : 'cursor-pointer'
              )}
              data-network-isolation-row=""
            >
              <span className="flex min-w-0 flex-col">
                <span>完全隔离（独立虚拟环境）</span>
                <span className="text-3xs text-muted-foreground" data-network-isolation-hint="">
                  {isolationBusy
                    ? '正在保存…'
                    : isolationEnabled
                      ? '已开启，当前及后续对话均在独立隔离环境中运行'
                      : '开启后对话会走单独的隔离环境'}
                </span>
              </span>
              <input
                type="checkbox"
                role="switch"
                aria-label="完全隔离（独立虚拟环境）"
                className="size-4 shrink-0 accent-primary"
                disabled={isolationBusy}
                checked={isolationEnabled}
                onChange={(event) => onToggleIsolation(event.currentTarget.checked)}
              />
            </label>
            {isolationError && (
              <span role="alert" className="text-3xs text-destructive">
                {isolationError}
              </span>
            )}
          </div>
        )}
        {isolationSetup}
        {memoryReclaim}
      </div>
    </header>
  )
}
