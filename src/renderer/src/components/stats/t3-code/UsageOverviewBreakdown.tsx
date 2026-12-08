/* oxlint-disable curly -- Retain upstream selection behavior. */
// Ported from pingdotgg/t3code@34846ca8d66b90e6da7323c447e24c2631e50cf9 (MIT, Copyright 2026 T3 Tools Inc.).
// See resources/licenses/t3-code/LICENSE and docs/source-provenance.md.
import { useState } from 'react'
import { useUsageMessages as useGT } from './usage-messages'
import { useIntlLocale as useLocale } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { Toggle, ToggleGroup } from './UsageToggleGroup'
import { UsageProviderMark as ProviderMark } from './UsageProviderMark'
import { usageFigureClass as figureClass } from './usage-loading-style'
import {
  isModelCostUnknown,
  type MergedUsage,
  type UsageChartWindow,
  type UsageProviderKind,
  type DailyTotals,
  type HourlyTotals
} from './usage-view-types'
import { formatUsd, formatTokens, formatPercent, formatDayShort } from './usage-format'
import { PROVIDER_PRESENTATION } from './usage-providers'
import { breakdownHourLabel, modelShare, sortModelsByTokens } from './usage-breakdown'

export function UsageOverviewBreakdown({
  merged,
  shownWindow,
  loadingProviders,
  activeProviders,
  onSelectModel
}: {
  merged: MergedUsage
  shownWindow: UsageChartWindow & { metric: 'cost' | 'tokens' }
  loadingProviders: ReadonlySet<UsageProviderKind>
  activeProviders: readonly UsageProviderKind[]
  onSelectModel: (key: string) => void
}) {
  const gt = useGT()
  const locale = useLocale()
  const { metric, hour12 } = shownWindow
  const shownHourly = shownWindow.resolution === 'hour'
  const loadingPartial = loadingProviders.size > 0
  const [breakdown, setBreakdown] = useState<'model' | 'time'>('model')
  const breakdownPeriods: readonly (DailyTotals | HourlyTotals)[] = (
    shownHourly ? merged.hourly : merged.daily
  ).toReversed()
  const breakdownModels =
    breakdown === 'model' && metric === 'tokens' ? sortModelsByTokens(merged.models) : merged.models
  const breakdownPeak = breakdownModels.reduce(
    (peak, model) => Math.max(peak, metric === 'tokens' ? model.totalTokens : model.costUsd),
    0
  )
  return (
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
                        merged.providers.find((entry) => entry.provider === provider)?.costKnown ===
                          false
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
  )
}
