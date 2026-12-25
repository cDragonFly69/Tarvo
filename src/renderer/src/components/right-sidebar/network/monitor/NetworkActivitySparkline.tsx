import type { NetworkRouteMode } from '../../../../../../shared/security/network-monitor-types'
import { cn } from '@/lib/class-names'
import { activityOf } from './network-monitor-presentation'

const BAR_HEIGHT = { min: 3, max: 14 } as const

function barColor(routeMode: NetworkRouteMode): string {
  if (routeMode === 'proxied') {
    return 'bg-emerald-500'
  }
  if (routeMode === 'self-ip' || routeMode === 'direct') {
    return 'bg-foreground/55'
  }
  return 'bg-muted-foreground/25'
}

export function NetworkActivitySparkline({
  buckets,
  routeMode,
  label
}: {
  buckets: readonly number[] | undefined
  routeMode: NetworkRouteMode
  label: string
}): React.JSX.Element {
  const slots = activityOf(buckets)
  return (
    <span
      className="flex h-3.5 w-[52px] shrink-0 items-end justify-between"
      role="img"
      aria-label={label}
    >
      {slots.map((value, index) => {
        const active = routeMode !== 'idle' && value > 0
        const height = active
          ? BAR_HEIGHT.min + Math.round(Math.min(1, value) * (BAR_HEIGHT.max - BAR_HEIGHT.min))
          : 2
        return (
          <span
            key={index}
            className={cn(
              'w-[3px] transition-[height,background-color] duration-300 ease-out motion-reduce:transition-none',
              active
                ? cn('rounded-[1px]', barColor(routeMode))
                : 'rounded-full bg-muted-foreground/25'
            )}
            style={{ height }}
          />
        )
      })}
    </span>
  )
}
