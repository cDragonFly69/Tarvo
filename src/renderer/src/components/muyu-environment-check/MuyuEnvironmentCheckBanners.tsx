import { AlertTriangle, CheckCircle2, CircleX } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { useTranslate } from '@/i18n/use-translate'
import type {
  MuyuEnvironmentCheckItem,
  MuyuEnvironmentCheckReport
} from '../../../../shared/muyu/environment-check/environment-check-types'
import { itemLabelKey, itemStatusTone } from './environment-check-copy'

export function StatusBadge({ item }: { item: MuyuEnvironmentCheckItem }): React.JSX.Element {
  const t = useTranslate()
  const tone = itemStatusTone(item)
  if (item.reason === 'ai-unreachable' || item.reason === 'proxy-unreachable') {
    return (
      <Badge variant="destructive">
        <CircleX aria-hidden />
        {t('muyu.environmentCheck.aiStatus.unreachable', 'Unreachable')}
      </Badge>
    )
  }
  if (tone === 'ok') {
    return (
      <Badge variant="success">
        <CheckCircle2 aria-hidden />
        {t('muyu.environmentCheck.badge.normal', 'OK')}
      </Badge>
    )
  }
  if (tone === 'warn') {
    return (
      <Badge variant="warning">
        <AlertTriangle aria-hidden />
        {item.mainlandChina
          ? t('muyu.environmentCheck.badge.mainlandChina', 'Mainland China')
          : t('muyu.environmentCheck.badge.mismatch', 'Mismatch')}
      </Badge>
    )
  }
  return (
    <Badge variant="comingSoon">
      {t('muyu.environmentCheck.badge.unavailable', 'Unavailable')}
    </Badge>
  )
}

export function SummaryBanner({
  report
}: {
  report: MuyuEnvironmentCheckReport
}): React.JSX.Element {
  const t = useTranslate()
  const unavailable = report.items.filter((item) => item.status === 'unavailable')
  if (report.hasMainlandChinaWarning) {
    return (
      <div className="rounded-md border border-status-warning-border bg-status-warning-background px-3 py-2 text-sm text-status-warning-text">
        <div className="font-medium">
          {t('muyu.environmentCheck.summary.mainlandChinaTitle', 'Mainland China signals detected')}
        </div>
        <div className="mt-1 text-xs">
          {t(
            'muyu.environmentCheck.summary.mainlandChinaBody',
            'Affected items: {{items}}. Mainland China signals in the network or system settings can trigger AI service risk controls.',
            {
              items: report.items
                .filter((item) => item.mainlandChina)
                .map((item) => t(itemLabelKey(item), item.id))
                .join('、')
            }
          )}
        </div>
      </div>
    )
  }
  if (report.hasAnyWarning) {
    return (
      <div className="rounded-md border border-status-warning-border bg-status-warning-background px-3 py-2 text-sm text-status-warning-text">
        <div className="font-medium">
          {t(
            'muyu.environmentCheck.summary.warningTitle',
            'Environment or connectivity problems detected'
          )}
        </div>
        <div className="mt-1 text-xs">
          {t(
            'muyu.environmentCheck.summary.warningBody',
            'Some checks did not pass. Use One-click fix or follow the guidance below.'
          )}
        </div>
      </div>
    )
  }
  if (unavailable.length > 0) {
    return (
      <div className="rounded-md border border-border bg-secondary px-3 py-2 text-sm">
        <div className="font-medium">
          {t('muyu.environmentCheck.summary.partialTitle', 'Some checks could not finish')}
        </div>
        <div className="mt-1 text-xs text-muted-foreground">
          {t(
            'muyu.environmentCheck.summary.partialBody',
            'Some checks returned no result. Follow the guidance below and check again.'
          )}
        </div>
      </div>
    )
  }
  return (
    <div className="rounded-md border border-status-success-border bg-status-success-background px-3 py-2 text-sm text-status-success-text">
      <div className="font-medium">
        {t('muyu.environmentCheck.summary.passTitle', 'All checks passed')}
      </div>
      <div className="mt-1 text-xs">
        {t(
          'muyu.environmentCheck.summary.passBody',
          'No mainland China signals, AI endpoints are reachable, and this computer matches the proxy IP.'
        )}
      </div>
    </div>
  )
}
