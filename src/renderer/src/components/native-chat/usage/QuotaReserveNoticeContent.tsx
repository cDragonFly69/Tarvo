export function QuotaReserveNoticeContent({
  headline,
  resetLabel,
  subtext
}: {
  headline: string
  resetLabel: string | null
  subtext: string
}): React.JSX.Element {
  return (
    <span className="flex flex-col gap-0.5">
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="font-medium text-foreground">{headline}</span>
        {resetLabel ? (
          <span className="inline-flex items-center whitespace-nowrap rounded-sm border border-status-warning-border/80 bg-background/70 px-1.5 py-px text-2xs font-medium text-status-warning-text tabular-nums">
            {resetLabel}
          </span>
        ) : null}
      </span>
      <span className="text-2xs leading-4 text-muted-foreground">{subtext}</span>
    </span>
  )
}
