import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import type { SkillStatsSummary } from '../../../../../shared/skill-stats/skill-stats-types'
import { formatCount, formatPercent } from '../t3-code/usage-format'

export function SkillStatsSummaryCards({ summary }: { summary: SkillStatsSummary }) {
  const t = useTranslate()
  const locale = useIntlLocale()

  return (
    <section
      className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
      aria-label={t('skillStats.summaryAria', 'Skill usage summary')}
    >
      <div className="flex min-w-0 flex-col gap-1.5 rounded-xl border border-border/70 bg-card px-5 py-4">
        <p className="text-xs font-medium text-muted-foreground">
          {t('skillStats.kpiTotalCalls', 'Total invocations')}
        </p>
        <p className="text-3xl font-semibold tracking-tight text-foreground tabular-nums">
          {formatCount(summary.totalInvocations, locale)}
        </p>
        <p className="truncate text-xs text-muted-foreground tabular-nums">
          {t('skillStats.kpiCallsBreakdown', 'Manual {{manual}} · Auto {{auto}}', {
            manual: formatCount(summary.manualCount, locale),
            auto: formatCount(summary.autoCount, locale)
          })}
        </p>
      </div>

      <div className="flex min-w-0 flex-col gap-1.5 rounded-xl border border-border/70 bg-card px-5 py-4">
        <p className="text-xs font-medium text-muted-foreground">
          {t('skillStats.kpiActiveSkills', 'Active skills')}
        </p>
        <p className="text-3xl font-semibold tracking-tight text-foreground tabular-nums">
          {formatCount(summary.activeSkillCount, locale)}
        </p>
        <p className="truncate text-xs text-muted-foreground tabular-nums">
          {t('skillStats.kpiTotalInstalled', '{{total}} installed total', {
            total: formatCount(summary.totalSkillCount, locale)
          })}
        </p>
      </div>

      <div className="flex min-w-0 flex-col gap-1.5 rounded-xl border border-border/70 bg-card px-5 py-4">
        <p className="text-xs font-medium text-muted-foreground">
          {t('skillStats.kpiUnusedSkills', 'Unused skills')}
        </p>
        <p className="text-3xl font-semibold tracking-tight text-foreground tabular-nums">
          {formatCount(summary.unusedSkillCount, locale)}
        </p>
        <p className="truncate text-xs text-muted-foreground">
          {t('skillStats.kpiUnusedHint', 'Zero invocations in window')}
        </p>
      </div>

      <div className="flex min-w-0 flex-col gap-1.5 rounded-xl border border-border/70 bg-card px-5 py-4">
        <p className="text-xs font-medium text-muted-foreground">
          {t('skillStats.kpiTriggerSplit', 'Manual / Auto ratio')}
        </p>
        <p className="text-3xl font-semibold tracking-tight text-foreground tabular-nums">
          {`${formatPercent(summary.manualRatio)} / ${formatPercent(summary.autoRatio)}`}
        </p>
        <p className="truncate text-xs text-muted-foreground tabular-nums">
          {summary.totalInvocations > 0
            ? t('skillStats.kpiTriggerCount', '{{manual}} manual · {{auto}} auto', {
                manual: formatCount(summary.manualCount, locale),
                auto: formatCount(summary.autoCount, locale)
              })
            : t('skillStats.kpiNoEvents', 'No invocations recorded')}
        </p>
      </div>
    </section>
  )
}
