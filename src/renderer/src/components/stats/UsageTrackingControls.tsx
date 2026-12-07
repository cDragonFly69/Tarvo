import { Button } from '../ui/button'
import type { useUsageOverviewData } from './use-usage-overview-data'
import { PROVIDER_PRESENTATION } from './t3-code/usage-providers'
import { useTranslate } from '@/i18n/use-translate'

export function UsageTrackingControls({
  data
}: {
  data: Pick<
    ReturnType<typeof useUsageOverviewData>,
    'overview' | 'enableProvider' | 'knownProviders'
  >
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="space-y-3 text-sm">
      <p>{t('auto.components.stats.UsageOverviewPane.49405ccc8d', 'Start tracking tokens')}</p>
      <div className="flex flex-wrap gap-2">
        {data.overview.providers.map((p) => (
          <Button
            key={p.id}
            size="sm"
            onClick={() => data.enableProvider(p.id)}
            disabled={!data.knownProviders[p.id]}
          >
            {PROVIDER_PRESENTATION[p.id].label}
          </Button>
        ))}
      </div>
    </div>
  )
}
