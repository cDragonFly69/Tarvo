import type { Translate } from '@/i18n/use-translate'

export function formatPipelineMonthDay(ms: number, locale: string): string {
  return new Intl.DateTimeFormat(locale, { month: 'long', day: 'numeric' }).format(new Date(ms))
}

export function formatPipelineCommitWhen(ms: number, locale: string, t: Translate): string {
  const days = Math.floor((Date.now() - ms) / 86_400_000)
  if (days <= 0) {
    return t('gitPipeline.today', 'Today')
  }
  if (days === 1) {
    return t('gitPipeline.yesterday', 'Yesterday')
  }
  if (days < 7) {
    return t('gitPipeline.daysAgo', '{{count}} days ago', { count: days })
  }
  return formatPipelineMonthDay(ms, locale)
}

export function formatSignedDiff(insertions: number, deletions: number): string {
  return `+${insertions} -${deletions}`
}
