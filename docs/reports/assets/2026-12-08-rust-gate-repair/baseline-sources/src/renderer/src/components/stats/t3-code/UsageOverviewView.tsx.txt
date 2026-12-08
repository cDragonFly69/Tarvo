/* oxlint-disable max-lines, curly -- Preserve the upstream view structure for audited source parity. */
// Ported from pingdotgg/t3code@34846ca8d66b90e6da7323c447e24c2631e50cf9 (MIT, Copyright 2026 T3 Tools Inc.).
// See resources/licenses/t3-code/LICENSE and docs/source-provenance.md.
import { useState } from 'react'
import { InfoIcon } from 'lucide-react'
import { useIntlLocale as useLocale } from '@/i18n/use-translate'
import { useUsageMessages as useGT } from './usage-messages'
import { cn } from '@/lib/class-names'
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip'
import { Toggle, ToggleGroup } from './UsageToggleGroup'
import { ProviderInstanceIcon } from './UsageProviderMark'
import {
  isModelCostUnknown,
  type MergedUsage,
  type UsageProviderKind,
  type UsageChartWindow,
  type DailyTotals,
  type HourlyTotals
} from './usage-view-types'
import { formatUsd, formatTokens, formatCount, formatPercent, formatDayShort } from './usage-format'
import {
  PROVIDER_ORDER,
  PROVIDER_PRESENTATION,
  providersWithUsage,
  rankProvidersByMetric
} from './usage-providers'
import {
  breakdownHourLabel,
  costTypeSegments,
  tokenTypeSegments,
  speedCostSegments,
  modelShare,
  sortModelsByTokens
} from './usage-breakdown'
import { UsageProviderChart } from './UsageProviderChart'
import { UsageShareBar } from './UsageShareBar'
import { SpeedPremium } from './UsageModelDialog'
const NO_SOURCE_MESSAGES: readonly string[] = []
export function UsageOverviewView({
  merged,
  shownWindow,
  loadingProviders,
  sourceMessages = NO_SOURCE_MESSAGES,
  onSelectModel
}: {
  readonly merged: MergedUsage
  readonly shownWindow: UsageChartWindow & { metric: 'cost' | 'tokens' }
  readonly loadingProviders: ReadonlySet<UsageProviderKind>
  readonly sourceMessages?: readonly string[]
  readonly onSelectModel: (key: string) => void
}) {
  const gt = useGT()
  const locale = useLocale()
  const { days, hours, hour12, referenceTime: untilTime, metric } = shownWindow
  const [breakdown, setBreakdown] = useState<'model' | 'time'>('model')
  const shownHourly = shownWindow.resolution === 'hour'
  const loadingPartial = loadingProviders.size > 0
  const providersWithData = new Set(providersWithUsage(merged.providers))
  const activeProviders = [...PROVIDER_ORDER].filter(
    (provider) => providersWithData.has(provider) || loadingProviders.has(provider)
  )
  const chartProviders = activeProviders.filter((provider) => {
    const totals = merged.providers.find((entry) => entry.provider === provider)
    return metric === 'cost' ? totals?.costKnown !== false : totals?.tokensKnown !== false
  })
  const chartLoadingProviders = new Set(
    chartProviders.filter((provider) => loadingProviders.has(provider))
  )
  const breakdownPeriods: readonly (DailyTotals | HourlyTotals)[] = (
    shownHourly ? merged.hourly : merged.daily
  ).toReversed()
  const breakdownModels =
    breakdown === 'model' && metric === 'tokens' ? sortModelsByTokens(merged.models) : merged.models
  const breakdownPeak = breakdownModels.reduce(
    (peak, model) => Math.max(peak, metric === 'tokens' ? model.totalTokens : model.costUsd),
    0
  )
  const rankedProviders = rankProvidersByMetric(activeProviders, merged.providers, metric)

  return (
    <div aria-busy={loadingPartial} className="flex flex-col gap-6">
      {sourceMessages.map((message) => (
        <p key={message} className="mb-4 text-sm text-muted-foreground">
          {message}
        </p>
      ))}
      <section className="grid gap-6 lg:grid-cols-[minmax(0,18rem)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-5">
          <div className="flex flex-col gap-1">
            <p
              className={cn(
                'text-4xl font-semibold text-foreground tabular-nums',
                figureClass(loadingPartial)
              )}
            >
              {metric === 'cost'
                ? merged.costKnown === false
                  ? gt('Unpriced')
                  : formatUsd(merged.costUsd, locale)
                : formatTokens(merged.totalTokens)}
            </p>
            <p className="inline-flex items-center gap-1 text-xs text-muted-foreground">
              <span>
                <span className={figureClass(loadingPartial)}>
                  {gt('{count, plural, one {{formatted} session} other {{formatted} sessions}}', {
                    count: merged.sessions,
                    formatted: formatCount(merged.sessions, locale)
                  })}
                </span>
                {metric === 'cost' && ` · ${gt('API estimate')}`}
              </span>
              {metric === 'cost' && merged.costQuality.unpricedShare > 0 && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      className="inline-flex"
                      aria-label={gt('Unpriced usage details')}
                    >
                      <InfoIcon className="size-3" aria-hidden />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent>
                    {gt('API estimate excludes {share} unpriced records.', {
                      share: formatPercent(merged.costQuality.unpricedShare)
                    })}
                  </TooltipContent>
                </Tooltip>
              )}
            </p>
          </div>

          {rankedProviders.map((provider) => {
            const totals = merged.providers.find((entry) => entry.provider === provider)
            const share = metric === 'cost' ? (totals?.costShare ?? 0) : (totals?.tokenShare ?? 0)
            const providerSessions = totals?.sessions ?? 0
            const sessionLabel = gt(
              '{count, plural, one {{formatted} session} other {{formatted} sessions}}',
              { count: providerSessions, formatted: formatCount(providerSessions, locale) }
            )
            const providerLoading = loadingProviders.has(provider)
            const awaitingData = providerLoading && !providersWithData.has(provider)
            return (
              <div key={provider} className="flex flex-col gap-1">
                <dl className="flex items-baseline justify-between gap-4">
                  <dt className="flex min-w-0 items-center gap-2 text-sm text-foreground">
                    <span
                      aria-hidden
                      className="size-2 shrink-0 rounded-full"
                      style={{
                        backgroundColor: PROVIDER_PRESENTATION[provider].color
                      }}
                    />
                    <ProviderMark provider={provider} className="size-4" />
                    <span className="flex min-w-0 items-baseline gap-1.5">
                      <span className="truncate">{PROVIDER_PRESENTATION[provider].label}</span>
                      <span
                        className={cn(
                          'shrink-0 whitespace-nowrap text-2xs text-muted-foreground tabular-nums',
                          figureClass(providerLoading),
                          awaitingData && 'invisible'
                        )}
                      >
                        {sessionLabel}
                      </span>
                    </span>
                  </dt>
                  <dd
                    className={cn(
                      'shrink-0 text-sm font-medium text-foreground tabular-nums',
                      figureClass(providerLoading)
                    )}
                  >
                    {awaitingData
                      ? '-'
                      : metric === 'cost'
                        ? totals?.costKnown === false
                          ? gt('Unpriced')
                          : formatUsd(totals?.costUsd ?? 0, locale)
                        : totals?.tokensKnown === false
                          ? gt('Not reported')
                          : formatTokens(totals?.totalTokens ?? 0)}
                  </dd>
                </dl>
                <p
                  className={cn(
                    'text-xs text-muted-foreground',
                    figureClass(providerLoading),
                    awaitingData && 'invisible'
                  )}
                >
                  {totals?.tokensKnown === false ? (
                    gt('Not reported')
                  ) : metric === 'cost' && totals?.costKnown === false ? (
                    <>
                      {formatTokens(totals.totalTokens)} {gt('Tokens')}
                    </>
                  ) : metric === 'cost' ? (
                    gt('{share} of cost · {tokens} tokens', {
                      share: formatPercent(share),
                      tokens: formatTokens(totals?.totalTokens ?? 0)
                    })
                  ) : (
                    gt('{share} of tokens · {cost}', {
                      share: formatPercent(share),
                      cost:
                        totals?.costKnown === false
                          ? gt('Unpriced')
                          : formatUsd(totals?.costUsd ?? 0, locale)
                    })
                  )}
                </p>
              </div>
            )
          })}
        </div>

        <div className="flex min-w-0 flex-col gap-3">
          <h2 className="text-sm font-medium text-foreground">
            {shownHourly
              ? metric === 'tokens'
                ? gt('Hourly processed tokens')
                : gt('Hourly cost')
              : metric === 'tokens'
                ? gt('Daily processed tokens')
                : gt('Daily cost')}
          </h2>
          {metric === 'cost' && merged.costKnown === false ? (
            <p className="text-sm text-muted-foreground">{gt('Unpriced')}</p>
          ) : (
            <UsageProviderChart
              providers={chartProviders}
              loadingProviders={chartLoadingProviders}
              days={days}
              daily={merged.daily}
              hours={hours}
              hourly={merged.hourly}
              metric={metric}
              referenceTime={untilTime}
              resolution={shownHourly ? 'hour' : 'day'}
              timeZone={shownWindow.timeZone}
              hour12={hour12}
            />
          )}
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-medium text-foreground">{gt('Totals')}</h2>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 py-1 md:grid-cols-5">
          <Metric
            loading={loadingPartial}
            label={gt('Processed tokens')}
            value={formatTokens(merged.totalTokens)}
          />
          <Metric
            loading={loadingPartial}
            label={gt('Cached input')}
            value={formatTokens(merged.cachedInputTokens)}
          />
          <Metric
            loading={loadingPartial}
            label={gt('Uncached input')}
            value={formatTokens(merged.uncachedInputTokens)}
          />
          <Metric
            loading={loadingPartial}
            label={gt('Output', { $context: 'output tokens' })}
            value={formatTokens(merged.outputTokens)}
          />
          <Metric
            loading={loadingPartial}
            label={gt('Cache savings')}
            value={
              merged.costQuality.cacheSavingsUsd === null
                ? gt('Unavailable')
                : formatUsd(merged.costQuality.cacheSavingsUsd, locale)
            }
          />
        </dl>
      </section>

      {merged.totalTokens > 0 && (metric === 'tokens' || merged.costKnown !== false) ? (
        <section
          className={cn('grid gap-x-12 gap-y-8 lg:grid-cols-2', figureClass(loadingPartial))}
        >
          {metric === 'tokens' ? (
            <UsageShareBar
              label={gt('Tokens by type')}
              segments={tokenTypeSegments(merged)}
              format={formatTokens}
            />
          ) : (
            <>
              <UsageShareBar
                label={gt('Cost by type')}
                segments={costTypeSegments(merged.categoryCost)}
                format={(value: number) => formatUsd(value, locale)}
              />
              {merged.speedCost.fast + merged.speedCost.ultrafast > 0 ? (
                <UsageShareBar
                  label={gt('Cost by speed')}
                  segments={speedCostSegments(merged.speedCost)}
                  format={(value: number) => formatUsd(value, locale)}
                  aside={<SpeedPremium premiumUsd={merged.speedCost.premium} />}
                />
              ) : null}
            </>
          )}
        </section>
      ) : null}

      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-medium text-foreground">{gt('Breakdown')}</h2>
          <ToggleGroup
            aria-label={gt('Usage breakdown')}
            variant="segmented"
            value={[breakdown]}
            onValueChange={(next) => {
              const value = next[0]
              if (value === 'model' || value === 'time') setBreakdown(value)
            }}
          >
            {(
              [
                { value: 'model', label: gt('Model') },
                { value: 'time', label: shownHourly ? gt('Hour') : gt('Day') }
              ] as const
            ).map((option) => (
              <Toggle key={option.value} value={option.value}>
                {option.label}
              </Toggle>
            ))}
          </ToggleGroup>
        </div>

        {breakdown === 'model' ? (
          <table className="w-full text-sm">
            <thead className="whitespace-nowrap">
              <tr className="border-b border-border text-right text-xs text-muted-foreground">
                <th className="py-2 pr-3 pl-2 text-left font-normal">#</th>
                <th className="w-full py-2 text-left font-normal">{gt('Model')}</th>
                <th className="py-2 pl-6 font-normal">{gt('Cost')}</th>
                <th className="hidden py-2 pl-6 font-normal sm:table-cell">{gt('Share')}</th>
                <th className="py-2 pr-2 pl-6 font-normal">{gt('Tokens')}</th>
              </tr>
            </thead>
            <tbody>
              {breakdownModels.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-muted-foreground">
                    {gt('No activity in this window.')}
                  </td>
                </tr>
              ) : (
                breakdownModels.map((model, index) => {
                  const key = `${model.provider}:${model.model}`
                  const value = metric === 'tokens' ? model.totalTokens : model.costUsd
                  const hasBar = value > 0 && breakdownPeak > 0
                  const share = modelShare(model, metric === 'tokens' ? 'tokens' : 'cost')
                  const rowFigures = figureClass(loadingProviders.has(model.provider))
                  return (
                    <tr
                      key={key}
                      className="relative border-b border-border/50 text-right whitespace-nowrap text-muted-foreground tabular-nums transition-colors hover:bg-muted/50 has-focus-visible:bg-muted/50"
                    >
                      <td className="py-2.5 pr-3 pl-2 text-left text-xs">{index + 1}</td>
                      <td className="py-2.5 text-left whitespace-normal">
                        <button
                          type="button"
                          onClick={() => onSelectModel(key)}
                          className={cn(
                            'flex items-center gap-2 text-left text-foreground outline-none after:absolute after:inset-0',
                            !hasBar && 'py-1'
                          )}
                        >
                          <ProviderMark provider={model.provider} className="size-3.5" />
                          {model.model}
                        </button>
                        {hasBar ? (
                          <div aria-hidden className={cn('mt-1.5 h-0.5 max-w-48', rowFigures)}>
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: `max(0.5rem, ${(value / breakdownPeak) * 100}%)`,
                                backgroundColor: PROVIDER_PRESENTATION[model.provider].color
                              }}
                            />
                          </div>
                        ) : null}
                      </td>
                      <td className={cn('py-2.5 pl-6 text-foreground', rowFigures)}>
                        {isModelCostUnknown(model) ? (
                          <span className="text-muted-foreground">{gt('Unpriced')}</span>
                        ) : (
                          formatUsd(model.costUsd, locale)
                        )}
                      </td>
                      <td className={cn('hidden py-2.5 pl-6 sm:table-cell', rowFigures)}>
                        {share === null ? '' : formatPercent(share)}
                      </td>
                      <td className={cn('py-2.5 pr-2 pl-6', rowFigures)}>
                        {formatTokens(model.totalTokens)}
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        ) : (
          <div
            className="overflow-x-auto outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            role="region"
            aria-label={gt('Usage breakdown by time')}
            tabIndex={0}
          >
            <table className="w-full text-sm whitespace-nowrap">
              <colgroup>
                <col className="w-2/5" />
              </colgroup>
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th className="py-2 pl-2 font-normal">{shownHourly ? gt('Hour') : gt('Day')}</th>
                  {activeProviders.map((provider) => (
                    <th key={provider} className="py-2 pl-4 text-right font-normal">
                      {PROVIDER_PRESENTATION[provider].label}
                    </th>
                  ))}
                  <th className="py-2 pl-4 text-right font-normal">{gt('Total')}</th>
                  <th className="py-2 pr-2 pl-4 text-right font-normal">{gt('Tokens')}</th>
                </tr>
              </thead>
              <tbody>
                {breakdownPeriods.length === 0 ? (
                  <tr>
                    <td
                      colSpan={activeProviders.length + 3}
                      className="py-6 text-center text-muted-foreground"
                    >
                      {gt('No activity in this window.')}
                    </td>
                  </tr>
                ) : (
                  breakdownPeriods.map((period) => (
                    <tr
                      key={'hourStart' in period ? period.hourStart : period.day}
                      className="border-b border-border/50 transition-colors hover:bg-muted/50"
                    >
                      <td className="py-2 pl-2 text-foreground">
                        {'hourStart' in period
                          ? breakdownHourLabel(
                              period.hourStart,
                              shownWindow.hours,
                              shownWindow.timeZone,
                              hour12,
                              locale
                            )
                          : formatDayShort(period.day, locale)}
                      </td>
                      {activeProviders.map((provider) => (
                        <td
                          key={provider}
                          className={cn(
                            'py-2 pl-4 text-right text-muted-foreground tabular-nums',
                            figureClass(loadingProviders.has(provider))
                          )}
                        >
                          {period.byProvider.get(provider)?.costKnown === false ||
                          merged.providers.find((entry) => entry.provider === provider)
                            ?.costKnown === false
                            ? gt('Unpriced')
                            : formatUsd(period.byProvider.get(provider)?.costUsd ?? 0, locale)}
                        </td>
                      ))}
                      <td
                        className={cn(
                          'py-2 pl-4 text-right text-foreground tabular-nums',
                          figureClass(loadingPartial)
                        )}
                      >
                        {period.costKnown === false || merged.costKnown === false
                          ? gt('Unpriced')
                          : formatUsd(period.costUsd, locale)}
                      </td>
                      <td
                        className={cn(
                          'py-2 pr-2 pl-4 text-right text-muted-foreground tabular-nums',
                          figureClass(loadingPartial)
                        )}
                      >
                        {formatTokens(period.totalTokens)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}

function ProviderMark({
  provider,
  className
}: {
  readonly provider: UsageProviderKind
  readonly className: string
}) {
  const presentation = PROVIDER_PRESENTATION[provider]
  return (
    <ProviderInstanceIcon
      driverKind={presentation.driverKind}
      displayName={presentation.label}
      iconClassName={className}
    />
  )
}

function figureClass(loading: boolean) {
  return cn('transition-opacity', loading && 'opacity-40 delay-150')
}

function Metric({
  label,
  value,
  loading
}: {
  readonly label: string
  readonly value: string
  readonly loading: boolean
}) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd
        className={cn('text-base font-medium text-foreground tabular-nums', figureClass(loading))}
      >
        {value}
      </dd>
    </div>
  )
}
