import { useMemo, useState } from 'react'
import { Activity, BarChart3, SlidersHorizontal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { formatContextTokenCount } from '../../../../../shared/native-chat/native-chat-context-usage-summary'
import type { SessionUsageSummary } from '../../../../../shared/agent-usage/session-pricing/session-usage-summary'
import { ModelPricingEditor } from '../../stats/model-pricing/ModelPricingEditor'
import { openT3UsageModal } from '../../stats/t3-code/T3UsageModal'

type SessionUsageCapsulePopoverProps = {
  summary: SessionUsageSummary | null
  memberName?: string
  emptyReason?: string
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
  memberName,
  emptyReason,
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

  const locale = useIntlLocale()
  const hasTurns = summary && summary.turnCount > 0
  const latestSpeed = summary?.latestTokensPerSecond
  const averageSpeed = summary?.averageTokensPerSecond
  const breakdown =
    summary &&
    ([
      [t('components.native-chat.sessionUsage.uncached', 'Uncached input'), summary.inputTokens],
      [
        t('components.native-chat.contextUsage.inspector.cacheWrite', 'Cache write'),
        summary.cacheCreationInputTokens
      ],
      [
        t('components.native-chat.contextUsage.inspector.cacheRead', 'Cache read'),
        summary.cacheReadInputTokens
      ],
      [t('components.native-chat.contextUsage.inspector.output', 'Output'), summary.outputTokens]
    ] as const)

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent
        tone="readout"
        side="top"
        align="end"
        collisionPadding={12}
        onOpenAutoFocus={(event) => event.preventDefault()}
        data-session-usage-popover=""
        className="w-88 max-w-[calc(100vw-2rem)]"
      >
        <div className="max-h-(--radix-popover-content-available-height) overflow-y-auto p-3 text-xs text-foreground scrollbar-sleek">
          {view === 'pricing' ? (
            <ModelPricingEditor
              compact
              sessionModels={sessionModelNames}
              onBack={() => setView('usage')}
            />
          ) : (
            <div className="flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="flex min-w-0 items-center gap-1.5 text-sm font-medium">
                  <Activity className="size-4 shrink-0 text-muted-foreground" />
                  <span className="truncate">
                    {t('components.native-chat.sessionUsage.title', 'Session usage')}
                    {memberName && ` · @${memberName}`}
                  </span>
                </h2>
                <span className="shrink-0 text-sm font-medium tabular-nums">
                  {hasTurns
                    ? t('components.native-chat.sessionUsage.totalTok', '{{tokens}} tok', {
                        tokens: summary.totalTokens.toLocaleString(locale)
                      })
                    : '—'}
                </span>
              </div>
              {hasTurns ? (
                <>
                  <div className="flex items-center justify-between gap-2 text-muted-foreground">
                    <span>
                      {t(
                        'components.native-chat.sessionUsage.scope',
                        'Loaded turns with full usage reports'
                      )}
                    </span>
                    <span className="shrink-0 tabular-nums">
                      {t('components.native-chat.sessionUsage.turnCount', '{{count}} turns', {
                        count: summary.turnCount
                      })}
                    </span>
                  </div>
                  <dl className="grid grid-cols-2 gap-x-5 gap-y-2 rounded-lg bg-muted/60 p-2.5 tabular-nums">
                    {breakdown?.map(([label, tokens]) => (
                      <div
                        className="flex flex-wrap items-baseline justify-between gap-x-1"
                        key={label}
                      >
                        <dt className="text-muted-foreground">{label}</dt>
                        <dd className="font-medium">{tokens.toLocaleString(locale)}</dd>
                      </div>
                    ))}
                  </dl>
                  <dl className="grid grid-cols-[1fr_auto] gap-x-2 gap-y-1.5 tabular-nums [&_dd]:text-right [&_dt]:text-muted-foreground">
                    <dt>{t('components.native-chat.sessionUsage.cacheHit', 'Cache hit')}</dt>
                    <dd>
                      {summary.cacheHitPercent === null ? '—' : `${summary.cacheHitPercent}%`}
                    </dd>
                    {latestSpeed != null && (
                      <>
                        <dt>
                          {t(
                            'components.native-chat.sessionUsage.latestSpeed',
                            'Latest turn output'
                          )}
                        </dt>
                        <dd>
                          {t('components.native-chat.sessionUsage.rate', '{{speed}} tok/s', {
                            speed: formatRate(latestSpeed)
                          })}
                        </dd>
                      </>
                    )}
                    {averageSpeed != null && averageSpeed !== latestSpeed && (
                      <>
                        <dt>
                          {t('components.native-chat.sessionUsage.averageSpeed', 'Average output')}
                        </dt>
                        <dd>
                          {t('components.native-chat.sessionUsage.rate', '{{speed}} tok/s', {
                            speed: formatRate(averageSpeed)
                          })}
                        </dd>
                      </>
                    )}
                    <dt>
                      {t('components.native-chat.sessionUsage.estimatedCost', 'Estimated cost')}
                    </dt>
                    <dd>
                      {summary.totalCostUsd !== null ? (
                        <>
                          <span className="font-medium">
                            {formatUsdCompact(summary.totalCostUsd)}
                          </span>
                          {summary.hasUnpricedModels && (
                            <span className="ml-1 text-muted-foreground">
                              {t('components.native-chat.sessionUsage.partial', '(partial)')}
                            </span>
                          )}
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setView('pricing')}
                          className="text-primary hover:underline"
                        >
                          {t(
                            'components.native-chat.sessionUsage.unpricedSet',
                            'Unpriced · Set rate'
                          )}
                        </button>
                      )}
                    </dd>
                  </dl>
                </>
              ) : (
                <p className="text-muted-foreground">
                  {emptyReason ??
                    t(
                      'components.native-chat.sessionUsage.empty',
                      'No full turn usage reports are available yet.'
                    )}
                </p>
              )}
              {summary?.latestRequestTokens != null && (
                <p className="text-muted-foreground">
                  {t(
                    'components.native-chat.sessionUsage.lastRequestOnly',
                    'Last request {{tokens}} tok, excluded from the total.',
                    { tokens: summary.latestRequestTokens.toLocaleString(locale) }
                  )}
                </p>
              )}

              {summary && summary.models.length > 0 ? (
                <div className="space-y-1 border-t border-border/70 pt-2">
                  <div className="text-xs font-medium text-muted-foreground">
                    {t('components.native-chat.sessionUsage.byModel', 'By model')}
                  </div>
                  <ul className="max-h-36 space-y-1 overflow-y-auto scrollbar-sleek pr-0.5">
                    {summary.models.map((row) => (
                      <li
                        key={row.normalizedModel}
                        data-session-usage-model-row={row.normalizedModel}
                        className="flex items-center justify-between gap-2 py-1"
                      >
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate text-xs font-medium" title={row.model}>
                            {row.model}
                          </span>
                          <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                            {row.turnsCount}×
                          </span>
                          {row.pricingSource === 'custom' ? (
                            <span className="shrink-0 rounded bg-primary/10 px-1 py-0.25 text-xs text-primary">
                              {t('components.native-chat.sessionUsage.customBadge', 'Custom')}
                            </span>
                          ) : null}
                        </div>
                        <div className="flex shrink-0 items-center gap-2 text-xs tabular-nums">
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

              <div className="flex flex-wrap items-center justify-between gap-1 border-t border-border pt-2">
                <Button
                  type="button"
                  variant="ghost-muted"
                  size="xs"
                  onClick={() => setView('pricing')}
                >
                  <SlidersHorizontal className="size-3" />
                  <span>
                    {t('components.native-chat.sessionUsage.customPricing', 'Custom pricing')}
                  </span>
                </Button>
                <Button
                  type="button"
                  variant="ghost-muted"
                  size="xs"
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
