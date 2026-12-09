import {
  interpolateQuotaColor,
  resolveQuotaVisualTier,
  type QuotaVisualTier
} from '@/components/status-bar/usage/quota-visual-spec'
import { cn } from '@/lib/class-names'
import type {
  ProviderFieldQuotaSummary,
  ProviderFieldQuotaTone
} from './provider-field-quota-summary'

export function quotaWindowPercentToneClass(value: number): string {
  const tier = resolveQuotaVisualTier(value, false)
  if (tier === 'depleted' || tier === 'critical-dashed') {
    return 'text-destructive font-semibold'
  }
  if (tier === 'low' || tier === 'amber') {
    return 'text-chat-warning font-semibold'
  }
  return 'text-status-success font-semibold'
}

export function NativeChatProviderQuotaFooter({
  quota,
  liveTone,
  liveTier,
  livePrimary,
  liveSecondary,
  barMotionClass,
  motionKey
}: {
  quota: ProviderFieldQuotaSummary
  liveTone: ProviderFieldQuotaTone
  liveTier: QuotaVisualTier | null
  livePrimary: number | null
  liveSecondary: number | null
  barMotionClass?: string
  motionKey: string
}): React.JSX.Element {
  return (
    <div
      key={motionKey}
      data-provider-field-quota={liveTone}
      className={cn('grid min-w-0 gap-1 px-0.5', barMotionClass)}
    >
      {liveTone === 'failed' ? (
        <div
          aria-hidden
          data-provider-quota-bar="failed-dashed"
          className="h-1 w-full rounded-full"
          style={{
            background:
              'repeating-linear-gradient(90deg, rgba(148, 163, 184, 0.65) 0 5px, transparent 5px 9px)'
          }}
        />
      ) : liveTone === 'depleted' ? (
        <div
          aria-hidden
          data-provider-quota-bar="depleted-grey"
          className="h-1 w-full rounded-full bg-muted-foreground/35"
        />
      ) : livePrimary !== null && liveTone !== 'neutral' ? (
        <div
          aria-hidden
          className="h-1 w-full overflow-hidden rounded-full bg-muted/80 dark:bg-muted/60"
        >
          <div
            data-provider-quota-bar={liveTier === 'critical-dashed' ? 'red-dashed' : 'solid'}
            className="h-full rounded-full"
            style={
              liveTier === 'critical-dashed'
                ? {
                    width: `${Math.max(9, livePrimary)}%`,
                    background:
                      'repeating-linear-gradient(90deg, rgb(239, 68, 68) 0 3.5px, transparent 3.5px 6px)'
                  }
                : {
                    width: `${Math.max(2, livePrimary)}%`,
                    backgroundColor: interpolateQuotaColor(livePrimary, false)
                  }
            }
          />
        </div>
      ) : null}
      <div className="flex min-w-0 items-center justify-between gap-1.5 text-2xs leading-tight tabular-nums text-muted-foreground transition-colors duration-200">
        {quota.primaryDuration && livePrimary !== null ? (
          <span className="min-w-0 truncate">
            {quota.poolLabel ? (
              <span className="font-medium text-foreground">{quota.poolLabel} · </span>
            ) : null}
            <span>{quota.primaryDuration} </span>
            <span className={quotaWindowPercentToneClass(livePrimary)}>
              {Math.round(livePrimary)}%
            </span>
          </span>
        ) : (
          <span className="min-w-0 truncate">{quota.leftLabel}</span>
        )}
        {quota.secondaryDuration && liveSecondary !== null ? (
          <span className="shrink-0">
            <span>{quota.secondaryDuration} </span>
            <span className={quotaWindowPercentToneClass(liveSecondary)}>
              {Math.round(liveSecondary)}%
            </span>
          </span>
        ) : quota.rightLabel ? (
          <span className="shrink-0">{quota.rightLabel}</span>
        ) : null}
      </div>
    </div>
  )
}
