import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { NativeChatBrandIcon } from '../../session/options/controls/NativeChatModelIcon'
import type { QuotaSwitchModelGroup, QuotaSwitchModelItem } from './quota-switch-model'

function modelQuotaBadgeClass(model: QuotaSwitchModelItem): string {
  if (model.disabled) {
    return 'bg-destructive/12 text-destructive'
  }
  const pct = model.quotaPercent
  if (pct === null || pct === undefined) {
    return 'bg-muted text-muted-foreground'
  }
  if (pct <= 0 || pct < 20) {
    return 'bg-destructive/12 text-destructive'
  }
  if (pct < 50) {
    return 'bg-amber-500/14 text-amber-700 dark:text-amber-300'
  }
  return 'bg-emerald-500/14 text-emerald-700 dark:text-emerald-300'
}

export function QuotaSwitchModelsTab({
  modelGroups,
  effectiveSelectedId,
  searchQuery,
  onSelectModel
}: {
  modelGroups: readonly QuotaSwitchModelGroup[]
  effectiveSelectedId: string | null
  searchQuery: string
  onSelectModel: (id: string) => void
}): React.JSX.Element {
  const t = useTranslate()

  if (modelGroups.length === 0) {
    return (
      <div className="px-3 py-6 text-center text-xs text-muted-foreground">
        {searchQuery
          ? t('components.native-chat.quotaSwitch.emptyModelsSearch', 'No matching models found')
          : t('components.native-chat.quotaSwitch.emptyModels', 'No other models available')}
      </div>
    )
  }

  return (
    <div
      role="listbox"
      aria-label={t('components.native-chat.quotaSwitch.tabModels', 'Switch model')}
      className="space-y-2.5"
    >
      {modelGroups.map((group) => (
        <div key={group.providerKey} className="space-y-1">
          <div className="flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
            <NativeChatBrandIcon brand={group.brand} size={13} />
            <span className="truncate">{group.providerName}</span>
          </div>
          <div className="space-y-0.5">
            {group.models.map((model) => {
              const isSelected = !model.disabled && model.id === effectiveSelectedId
              return (
                <button
                  key={model.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  aria-disabled={Boolean(model.disabled)}
                  disabled={Boolean(model.disabled)}
                  data-quota-model-id={model.modelId}
                  onClick={() => {
                    if (!model.disabled) {
                      onSelectModel(model.id)
                    }
                  }}
                  className={cn(
                    'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors duration-100',
                    model.disabled
                      ? 'cursor-not-allowed opacity-55'
                      : isSelected
                        ? 'bg-accent/80 ring-1 ring-primary/40'
                        : 'hover:bg-accent/50'
                  )}
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate text-xs font-medium text-foreground">
                      {model.label}
                    </span>
                    {model.isCurrent ? (
                      <span className="shrink-0 rounded bg-muted px-1 py-0.5 text-[10px] text-muted-foreground">
                        {t('components.native-chat.quotaSwitch.current', 'Current')}
                      </span>
                    ) : null}
                  </div>
                  {model.quotaStatusLabel ? (
                    <span
                      className={cn(
                        'shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium tabular-nums',
                        modelQuotaBadgeClass(model)
                      )}
                    >
                      {model.quotaStatusLabel}
                    </span>
                  ) : null}
                </button>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}
