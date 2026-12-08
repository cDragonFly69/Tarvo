import { Button } from '../ui/button'
import { useTranslate } from '@/i18n/use-translate'

export function AntigravityUsageNotice({
  enabled,
  missingUsageEvents,
  onEnable
}: {
  enabled: boolean | undefined
  missingUsageEvents: number
  onEnable: () => void
}): React.JSX.Element | null {
  const t = useTranslate()
  if (enabled && missingUsageEvents === 0) {
    return null
  }
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
      {missingUsageEvents > 0 ? (
        <span>
          {t(
            't3Usage.source.antigravityMissing',
            '{{count}} Antigravity records have no reported token consumption.',
            { count: missingUsageEvents }
          )}
        </span>
      ) : null}
      {!enabled ? (
        <Button size="sm" variant="outline" disabled={enabled === undefined} onClick={onEnable}>
          {t('auto.components.stats.usage.overview.sections.57d1448ef8', 'Enable')} Antigravity
        </Button>
      ) : null}
    </div>
  )
}
