import type {
  ProviderSourceModelWindowGroup,
  ProviderSourceQuotaDisplayMode,
  ProviderSourceQuotaRing
} from './provider-source-account-presentation'

const MINI_RING_RADIUS = 10.5
const MINI_RING_CIRCUMFERENCE = 2 * Math.PI * MINI_RING_RADIUS

export function MiniQuotaRing({ ring }: { ring: ProviderSourceQuotaRing }): React.JSX.Element {
  const dashOffset = MINI_RING_CIRCUMFERENCE * (1 - ring.remainingPercent / 100)
  return (
    <span
      className="flex min-w-[34px] flex-col items-center gap-0.5"
      title={`${ring.label} ${ring.remainingPercent}%`}
    >
      <span className="relative grid size-[26px] place-items-center">
        <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden>
          <circle
            cx="13"
            cy="13"
            r={MINI_RING_RADIUS}
            fill="none"
            stroke={ring.isCriticalDashed ? 'rgba(239, 68, 68, 0.35)' : 'rgba(148, 163, 184, 0.24)'}
            strokeWidth="2.4"
            strokeDasharray={ring.isCriticalDashed ? '2.4 2.4' : undefined}
          />
          {ring.remainingPercent > 0 ? (
            <circle
              cx="13"
              cy="13"
              r={MINI_RING_RADIUS}
              fill="none"
              stroke={ring.color}
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeDasharray={MINI_RING_CIRCUMFERENCE}
              strokeDashoffset={dashOffset}
              transform="rotate(-90 13 13)"
            />
          ) : null}
        </svg>
        <span
          className="absolute text-3xs font-bold tracking-tight tabular-nums"
          style={{ color: ring.color }}
        >
          {ring.remainingPercent}
        </span>
      </span>
      <span className="text-3xs leading-none font-medium text-muted-foreground">{ring.tag}</span>
    </span>
  )
}

function WindowChip({ ring }: { ring: ProviderSourceQuotaRing }): React.JSX.Element {
  const color = ring.remainingPercent <= 0 ? 'rgb(239, 68, 68)' : ring.color
  return (
    <span className="inline-flex items-center gap-0.5 rounded bg-muted/65 px-1.5 py-0.5 text-3xs leading-none tabular-nums">
      <span className="text-muted-foreground">{ring.tag}</span>
      <span className="font-semibold" style={{ color }}>
        {ring.remainingPercent}%
      </span>
    </span>
  )
}

export function ProviderSourceQuotaDisplay({
  mode,
  windowRings,
  modelGroups,
  tooltip
}: {
  mode: ProviderSourceQuotaDisplayMode
  windowRings: readonly ProviderSourceQuotaRing[]
  modelGroups: readonly ProviderSourceModelWindowGroup[]
  tooltip?: string
}): React.JSX.Element {
  if (mode === 'models' && modelGroups.length > 0) {
    return (
      <span
        data-provider-source-quota-models=""
        title={tooltip || undefined}
        className="flex shrink-0 flex-col items-end gap-1"
      >
        {modelGroups.map((item) => (
          <span key={item.group ?? 'default'} className="inline-flex items-center gap-1">
            {item.group ? (
              <span className="min-w-[34px] text-right text-3xs font-medium text-muted-foreground">
                {item.group}
              </span>
            ) : null}
            {item.fiveHour ? <WindowChip ring={item.fiveHour} /> : null}
            {item.weekly ? <WindowChip ring={item.weekly} /> : null}
          </span>
        ))}
      </span>
    )
  }
  return (
    <span
      data-provider-source-quota-rings=""
      title={tooltip || undefined}
      className="inline-flex shrink-0 items-center gap-1.5"
    >
      {windowRings.map((ring) => (
        <MiniQuotaRing key={ring.tag} ring={ring} />
      ))}
    </span>
  )
}
