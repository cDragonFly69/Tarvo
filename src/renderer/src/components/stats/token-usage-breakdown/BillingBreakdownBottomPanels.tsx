import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import {
  localUsageDayKeyForTime,
  type UsageBillingBreakdownModel,
  type UsageBillingDailyPoint,
  type UsageBillingRecord
} from '../../../../../shared/agent-usage/analytics/usage-billing-breakdown'
import { formatDayShort, formatTokens } from '../t3-code/usage-format'
import {
  billingBadgeStyle,
  billingBadgeText,
  billingRowLabel,
  BILLING_COLORS
} from './billing-breakdown-display'

function DailyTrendChart({
  daily,
  startDay,
  endDay
}: {
  daily: readonly UsageBillingDailyPoint[]
  startDay: string
  endDay: string
}) {
  const t = useTranslate()
  const locale = useIntlLocale()
  const maxTokens = Math.max(1, ...daily.map((point) => point.totalTokens))
  const tickStep = Math.max(1, Math.ceil(daily.length / 5))
  const isTick = (index: number) =>
    index === 0 || index === daily.length - 1 || index % tickStep === 0
  const rangeText =
    startDay === endDay
      ? formatDayShort(startDay, locale)
      : `${formatDayShort(startDay, locale)} – ${formatDayShort(endDay, locale)}`
  return (
    <section
      className="flex min-w-0 flex-col rounded-xl border border-border/70 bg-card px-5 py-4"
      aria-label={t('tokenBreakdown.dailyTrendTitle', 'Daily consumption trend ({{range}})', {
        range: rangeText
      })}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-foreground">
          {t('tokenBreakdown.dailyTrendTitle', 'Daily consumption trend ({{range}})', {
            range: rangeText
          })}
        </h3>
        <div className="flex items-center gap-3 text-2xs text-muted-foreground">
          {(['subscription', 'api'] as const).map((billing) => (
            <span key={billing} className="inline-flex items-center gap-1.5">
              <span
                className="size-2 rounded-full"
                style={{ backgroundColor: BILLING_COLORS[billing] }}
                aria-hidden
              />
              {billingBadgeText(billing, t)}
            </span>
          ))}
        </div>
      </div>
      <div className="mt-4 min-w-0 overflow-x-auto scrollbar-sleek">
        <div className="min-w-[18rem] px-1.5">
          <div
            className="flex h-36 items-end gap-1"
            role="group"
            aria-label={t('tokenBreakdown.dailyTrendChart', 'Daily consumption chart')}
          >
            {daily.map((point) => {
              const subscriptionHeight = (point.subscriptionTokens / maxTokens) * 100
              const apiHeight = (point.apiTokens / maxTokens) * 100
              const label = t(
                'tokenBreakdown.dayTooltip',
                '{{day}} · Subscription {{subscription}} · API {{api}}',
                {
                  day: point.day,
                  subscription: formatTokens(point.subscriptionTokens),
                  api: formatTokens(point.apiTokens)
                }
              )
              return (
                <div
                  key={point.day}
                  className="flex h-full min-w-[3px] max-w-12 flex-1 flex-col justify-end"
                  title={label}
                  aria-label={label}
                >
                  <div className="flex h-full w-full flex-col-reverse overflow-hidden rounded-t-[3px]">
                    {point.subscriptionTokens > 0 ? (
                      <div
                        className="w-full min-h-[2px]"
                        style={{
                          height: `${subscriptionHeight}%`,
                          backgroundColor: BILLING_COLORS.subscription
                        }}
                      />
                    ) : null}
                    {point.apiTokens > 0 ? (
                      <div
                        className="w-full min-h-[2px]"
                        style={{
                          height: `${apiHeight}%`,
                          backgroundColor: BILLING_COLORS.api
                        }}
                      />
                    ) : null}
                  </div>
                </div>
              )
            })}
          </div>
          <div className="mt-2 flex gap-1">
            {daily.map((point, index) => (
              <span
                key={point.day}
                className="min-w-0 flex-1 text-center text-2xs whitespace-nowrap text-muted-foreground tabular-nums"
              >
                {isTick(index) ? point.day.slice(5).replace('-', '/') : ''}
              </span>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}

function formatRecordTime(record: UsageBillingRecord, locale: string, todayKey: string): string {
  const date = new Date(record.time)
  const time = date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
  const day = localUsageDayKeyForTime(record.time)
  return day === todayKey
    ? time
    : `${date.toLocaleDateString(locale, { month: 'numeric', day: 'numeric' })} ${time}`
}

function RecentRecordRow({ record, todayKey }: { record: UsageBillingRecord; todayKey: string }) {
  const t = useTranslate()
  const locale = useIntlLocale()
  return (
    <li className="flex items-start justify-between gap-3 py-2.5">
      <span className="w-16 shrink-0 text-xs text-muted-foreground tabular-nums">
        {formatRecordTime(record, locale, todayKey)}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-sm font-medium text-foreground">
            {billingRowLabel(record, t)}
          </span>
          <span
            className="inline-flex h-4 shrink-0 items-center rounded-md px-1.5 text-2xs font-medium leading-none"
            style={billingBadgeStyle(record.billing)}
          >
            {billingBadgeText(record.billing, t)}
          </span>
        </div>
        <p className="truncate text-xs text-muted-foreground">
          {record.model ?? t('tokenBreakdown.modelUnknown', 'Model not reported')}
        </p>
      </div>
      <div className="shrink-0 text-right">
        <p className="text-sm font-medium text-foreground tabular-nums">
          {formatTokens(record.totalTokens)}
        </p>
        <p className="text-2xs text-muted-foreground tabular-nums">
          {t('tokenBreakdown.recentSplit', 'In {{input}} · Out {{output}}', {
            input: formatTokens(record.inputTokens),
            output: formatTokens(record.outputTokens)
          })}
        </p>
      </div>
    </li>
  )
}

export function BillingBreakdownBottomPanels({
  model,
  now
}: {
  model: UsageBillingBreakdownModel
  now: number
}) {
  const t = useTranslate()
  const todayKey = localUsageDayKeyForTime(now)
  return (
    <section className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
      <DailyTrendChart
        daily={model.daily}
        startDay={model.window.startDay}
        endDay={model.window.endDay}
      />
      <section
        className="flex min-w-0 flex-col rounded-xl border border-border/70 bg-card px-5 py-4"
        aria-label={t('tokenBreakdown.recentTitle', 'Recent consumption')}
      >
        <h3 className="text-sm font-semibold text-foreground">
          {t('tokenBreakdown.recentTitle', 'Recent consumption')}
        </h3>
        <ul className="mt-1 max-h-60 divide-y divide-border/50 overflow-y-auto scrollbar-sleek">
          {model.recent.slice(0, 20).map((record) => (
            <RecentRecordRow
              key={`${record.provider}:${record.id}`}
              record={record}
              todayKey={todayKey}
            />
          ))}
        </ul>
      </section>
    </section>
  )
}
