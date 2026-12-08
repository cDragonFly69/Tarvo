import { defineFixture } from '@/component-fixtures/component-fixture'
import { setRendererUiLanguage } from '@/i18n/i18n'
import { ProviderQuotaRing } from './ProviderQuotaRing'

export const tierStatesShowcase = defineFixture({
  width: 560,
  setup: () => setRendererUiLanguage('zh'),
  render: () => {
    const states: {
      title: string
      outerUsed: number | null
      innerUsed: number | null
      hasReading: boolean
      isFailed?: boolean
    }[] = [
      { title: '充足 78%', outerUsed: 22, innerUsed: 16, hasReading: true },
      { title: '琥珀橙 46%', outerUsed: 54, innerUsed: 45, hasReading: true },
      { title: '红虚线 12%', outerUsed: 88, innerUsed: 86, hasReading: true },
      { title: '耗尽 0%', outerUsed: 100, innerUsed: 100, hasReading: true },
      { title: '失败 --', outerUsed: null, innerUsed: null, hasReading: false, isFailed: true }
    ]
    return (
      <div className="flex items-center gap-4 bg-background p-5">
        {states.map((state) => (
          <div
            key={state.title}
            className="flex flex-col items-center gap-2 rounded-xl border border-border bg-popover px-3 py-2.5"
          >
            <ProviderQuotaRing
              provider="antigravity"
              outerUsedPercent={state.outerUsed}
              innerUsedPercent={state.innerUsed}
              hasReading={state.hasReading}
              isFailed={state.isFailed}
              size={44}
            />
            <span className="text-[11px] font-medium text-muted-foreground tabular-nums">
              {state.title}
            </span>
          </div>
        ))}
      </div>
    )
  }
})
