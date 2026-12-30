import React from 'react'
import { RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { ModelPricingDialogTrigger } from '../model-pricing/ModelPricingDialogTrigger'
import { Toggle, ToggleGroup } from '../t3-code/UsageToggleGroup'
import type { KettuUsageSubView, KettuUsageTab } from './kettu-usage-types'

const SUBVIEW_PILL =
  'h-6.5 rounded-md px-2.5 text-xs font-medium data-[state=on]:bg-background data-[state=on]:text-foreground data-[state=on]:shadow-xs sm:text-xs'

function isKettuUsageSubView(value: string | undefined): value is KettuUsageSubView {
  return value === 'overview' || value === 'log' || value === 'skills'
}

export function UsagePageHeader({
  tab,
  subView,
  isBusy,
  onSubViewChange,
  onRefresh
}: {
  tab: KettuUsageTab
  subView: KettuUsageSubView
  isBusy: boolean
  onSubViewChange: (next: KettuUsageSubView) => void
  onRefresh: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <header className="tavro-u-pad flex flex-wrap items-center gap-3 pt-8 pb-1">
      <h1 className="text-xl font-semibold tracking-tight text-foreground">
        {t('kettuUsage.page.title', 'Usage')}
      </h1>
      {tab === 'usage' ? (
        <ToggleGroup
          aria-label={t('kettuUsage.subView.label', 'View mode')}
          className="rounded-lg bg-muted/65 p-0.5"
          value={[subView]}
          onValueChange={(next) => {
            const v = next[0]
            if (isKettuUsageSubView(v)) {
              onSubViewChange(v)
            }
          }}
        >
          <Toggle value="overview" className={SUBVIEW_PILL}>
            {t('kettuUsage.subView.overview', 'Overview')}
          </Toggle>
          <Toggle value="log" className={SUBVIEW_PILL}>
            {t('kettuUsage.subView.log', 'Log')}
          </Toggle>
          <Toggle value="skills" className={SUBVIEW_PILL}>
            {t('kettuUsage.subView.skills', 'Skills')}
          </Toggle>
        </ToggleGroup>
      ) : null}
      <div className="ml-auto flex items-center gap-1.5">
        <ModelPricingDialogTrigger />
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={onRefresh}
          disabled={isBusy}
          aria-busy={isBusy}
          aria-label={t('kettuUsage.page.refresh', 'Refresh usage')}
        >
          <RefreshCw className={`size-4 ${isBusy ? 'animate-spin' : ''}`} />
        </Button>
      </div>
    </header>
  )
}
