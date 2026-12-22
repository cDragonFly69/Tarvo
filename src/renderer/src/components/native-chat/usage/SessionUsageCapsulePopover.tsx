import { useMemo, useState } from 'react'
import { Activity, BarChart3, SlidersHorizontal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import { formatContextTokenCount } from '../../../../../shared/native-chat/native-chat-context-usage-summary'
import type { SessionUsageSummary } from '../../../../../shared/agent-usage/session-pricing/session-usage-summary'
import { ModelPricingEditor } from '../../stats/model-pricing/ModelPricingEditor'
import { openT3UsageModal } from '../../stats/t3-code/T3UsageModal'
import type { NativeChatTurnTelemetry } from './native-chat-turn-telemetry'

type SessionUsageCapsulePopoverProps = {
  summary: SessionUsageSummary | null
  fallbackTelemetry?: NativeChatTurnTelemetry | null
  children: React.ReactNode
}

function formatRate(tokensPerSecond: number): string {
  return tokensPerSecond >= 100 ? String(Math.round(tokensPerSecond)) : tokensPerSecond.toFixed(1)
}

function formatUsdCompact(costUsd: number): string {
  if (costUsd === 0) {
    return '$0.00'
  }
  if (costUsd < 0.01) {
    return `$${costUsd.toFixed(4)}`
  }
  return `$${costUsd.toFixed(2)}`
}

export function SessionUsageCapsulePopover({
  summary,
  fallbackTelemetry,
  children
}: SessionUsageCapsulePopoverProps): React.JSX.Element {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const [view, setView] = useState<'usage' | 'pricing'>('usage')

  const handleOpenChange = (next: boolean): void => {
    setOpen(next)
    if (!next) {
      setView('usage')
    }
  }

  const sessionModelNames = useMemo(
    () => (summary ? summary.models.map((row) => row.model) : []),
    [summary]
  )

  const hasSummaryTurns = Boolean(summary && summary.turnCount > 0)
  const latestSpeed = summary?.latestTokensPerSecond ?? fallbackTelemetry?.tokensPerSecond ?? null
  const avgSpeed = summary?.averageTokensPerSecond ?? null
  const cacheHitPercent = summary?.cacheHitPercent ?? fallbackTelemetry?.cacheHitPercent ?? null
  const cacheReadTokens = summary?.cacheReadInputTokens ?? fallbackTelemetry?.cacheReadTokens ?? 0

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent
        tone="readout"
        side="top"
        align="center"
        data-session-usage-popover=""
        className="w-80 max-w-[calc(100vw-2rem)] sm:w-96"
      >
        <div className="p-3 text-xs text-foreground">
          {view === 'pricing' ? (
            <ModelPricingEditor
              compact
              sessionModels={sessionModelNames}
              onBack={() => setView('usage')}
            />
          ) : (
            <div className="flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2 border-b border-border pb-2">
                <div className="flex min-w-0 items-center gap-1.5 font-medium">
                  <Activity className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="truncate">
                    {t('components.native-chat.sessionUsage.title', 'Session usage')}
                  </span>
                  {hasSummaryTurns && summary ? (
                    <span className="rounded bg-muted px-1.5 py-0.5 text-2xs font-normal text-muted-foreground tabular-nums">
                      {t('components.native-chat.sessionUsage.turnCount', '{{count}} turns', {
                        count: summary.turnCount
                      })}
                    </span>
                  ) : null}
                </div>
                <span className="shrink-0 font-mono text-xs font-medium tabular-nums">
                  {hasSummaryTurns && summary
                    ? t('components.native-chat.sessionUsage.totalTok', '{{tokens}} tok', {
                        tokens: formatContextTokenCount(summary.totalTokens)
                      })
                    : fallbackTelemetry
                      ? t('components.native-chat.sessionUsage.totalTok', '{{tokens}} tok', {
                          tokens: formatContextTokenCount(
                            fallbackTelemetry.cacheReadTokens + fallbackTelemetry.outputTokens
                          )
                        })
                      : '—'}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-md border border-border/70 bg-muted/30 px-2.5 py-1.5">
                  <div className="text-2xs text-muted-foreground">
                    {t('components.native-chat.sessionUsage.cacheHit', 'Cache hit')}
                  </div>
                  <div className="mt-0.5 font-mono text-xs font-medium tabular-nums">
                    {cacheHitPercent !== null ? `${cacheHitPercent}%` : '—'}
                    {cacheReadTokens > 0 ? (
                      <span className="ml-1 text-2xs font-normal text-muted-foreground">
                        ({formatContextTokenCount(cacheReadTokens)})
                      </span>
                    ) : null}
                  </div>
                </div>

                <div className="rounded-md border border-border/70 bg-muted/30 px-2.5 py-1.5">
                  <div className="text-2xs text-muted-foreground">
                    {t('components.native-chat.sessionUsage.estimatedCost', 'Estimated cost')}
                  </div>
                  <div className="mt-0.5 font-mono text-xs font-medium tabular-nums">
                    {summary && summary.totalCostUsd !== null ? (
                      <>
                        {formatUsdCompact(summary.totalCostUsd)}
                        {summary.hasUnpricedModels ? (
                          <span className="ml-1 text-2xs font-normal text-muted-foreground">
                            {t('components.native-chat.sessionUsage.partial', '(partial)')}
                          </span>
                        ) : null}
                      </>
                    ) : summary?.allUnpriced ? (
                      <button
                        type="button"
                        onClick={() => setView('pricing')}
                        className="font-sans text-2xs font-normal text-primary underline-offset-2 hover:underline"
                      >
                        {t(
                          'components.native-chat.sessionUsage.unpricedSet',
                          'Unpriced · Set rate'
                        )}
                      </button>
                    ) : (
                      '—'
                    )}
                  </div>
                </div>

                {latestSpeed !== null ? (
                  <div className="col-span-2 flex items-center justify-between rounded-md border border-border/70 bg-muted/30 px-2.5 py-1.5">
                    <span className="text-2xs text-muted-foreground">
                      {t('components.native-chat.sessionUsage.outputSpeed', 'Output speed')}
                    </span>
                    <span className="font-mono text-xs font-medium tabular-nums">
                      {formatRate(latestSpeed)} tok/s
                      {avgSpeed !== null && Math.abs(avgSpeed - latestSpeed) >= 0.5 ? (
                        <span className="ml-1.5 text-2xs font-normal text-muted-foreground">
                          {t('components.native-chat.sessionUsage.avgSpeed', '(avg {{speed}})', {
                            speed: formatRate(avgSpeed)
                          })}
                        </span>
                      ) : null}
                    </span>
                  </div>
                ) : null}
              </div>

              {hasSummaryTurns && summary ? (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-2xs text-muted-foreground tabular-nums">
                  <span>
                    {t('components.native-chat.sessionUsage.inTok', 'In {{tokens}}', {
                      tokens: formatContextTokenCount(
                        summary.inputTokens + summary.cacheCreationInputTokens
                      )
                    })}
                  </span>
                  <span>
                    {t('components.native-chat.sessionUsage.cacheTok', 'Cache {{tokens}}', {
                      tokens: formatContextTokenCount(summary.cacheReadInputTokens)
                    })}
                  </span>
                  <span>
                    {t('components.native-chat.sessionUsage.outTok', 'Out {{tokens}}', {
                      tokens: formatContextTokenCount(summary.outputTokens)
                    })}
                  </span>
                </div>
              ) : null}

              {summary && summary.models.length > 0 ? (
                <div className="space-y-1 border-t border-border/70 pt-2">
                  <div className="text-2xs font-medium text-muted-foreground">
                    {t('components.native-chat.sessionUsage.byModel', 'By model')}
                  </div>
                  <ul className="max-h-36 space-y-1 overflow-y-auto scrollbar-sleek pr-0.5">
                    {summary.models.map((row) => (
                      <li
                        key={row.normalizedModel}
                        data-session-usage-model-row={row.normalizedModel}
                        className="flex items-center justify-between gap-2 rounded-md bg-muted/25 px-2 py-1"
                      >
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate font-mono text-2xs font-medium">
                            {row.model}
                          </span>
                          <span className="shrink-0 text-2xs text-muted-foreground tabular-nums">
                            {row.turnsCount}×
                          </span>
                          {row.pricingSource === 'custom' ? (
                            <span className="shrink-0 rounded bg-primary/10 px-1 py-0.25 text-2xs text-primary">
                              {t('components.native-chat.sessionUsage.customBadge', 'Custom')}
                            </span>
                          ) : null}
                        </div>
                        <div className="flex shrink-0 items-center gap-2 font-mono text-2xs tabular-nums">
                          <span className="text-muted-foreground">
                            {formatContextTokenCount(row.totalTokens)}
                          </span>
                          <span className="min-w-12 text-right font-medium">
                            {row.costUsd !== null
                              ? formatUsdCompact(row.costUsd)
                              : t('components.native-chat.sessionUsage.unpriced', 'Unpriced')}
                          </span>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              <div className="flex items-center justify-between gap-2 border-t border-border pt-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  className="h-6 gap-1 px-1.5 text-2xs text-muted-foreground hover:text-foreground"
                  onClick={() => setView('pricing')}
                >
                  <SlidersHorizontal className="size-3" />
                  <span>
                    {t('components.native-chat.sessionUsage.customPricing', 'Custom pricing')}
                  </span>
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  className="h-6 gap-1 px-1.5 text-2xs text-muted-foreground hover:text-foreground"
                  onClick={() => {
                    setOpen(false)
                    openT3UsageModal('breakdown')
                  }}
                >
                  <BarChart3 className="size-3" />
                  <span>
                    {t('components.native-chat.sessionUsage.globalBreakdown', 'Global breakdown')}
                  </span>
                </Button>
              </div>
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}
