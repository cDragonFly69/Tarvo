// Ported from pingdotgg/t3code@34846ca8d66b90e6da7323c447e24c2631e50cf9
// apps/web/src/components/settings/ProviderSettingsPanel.tsx & ProviderInstanceCard.tsx
// (MIT, Copyright 2026 T3 Tools Inc.)
import { useEffect, useId, useState, type ReactNode } from 'react'
import { Archive, BarChart3, ChevronDown, Pin, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { useAppStore } from '@/store/index'
import { openT3UsageModal } from '@/components/stats/t3-code/T3UsageModal'
import { useSettingsTargetReveal } from '../../section-layout/settings-target-highlight'
import {
  DEFAULT_HIDDEN_ACCOUNT_PROVIDERS,
  readHiddenAccountProviders,
  writeHiddenAccountProviders,
  type AccountProviderId
} from '../account-provider-preferences'
import { T3_PROVIDER_STATUS_STYLES, type T3ProviderStatusSummary } from './provider-status'

export type T3AgentProviderItem = {
  readonly id: AccountProviderId
  readonly label: string
  readonly icon: ReactNode
  readonly matchesSearch: boolean
  readonly status: T3ProviderStatusSummary
  readonly content: ReactNode
}

function ProviderDetailContent({
  provider,
  active,
  onReveal
}: {
  readonly provider: T3AgentProviderItem
  readonly active: boolean
  readonly onReveal: () => void
}): React.JSX.Element {
  const revealRef = useSettingsTargetReveal<HTMLDivElement>(onReveal)
  return (
    <div
      ref={revealRef}
      hidden={!active}
      className={cn('min-w-0 space-y-6', !active && 'hidden')}
      data-account-provider-panel={provider.id}
    >
      {provider.content}
    </div>
  )
}

function ProviderMasterRow({
  provider,
  selected,
  stored,
  onSelect
}: {
  readonly provider: T3AgentProviderItem
  readonly selected: boolean
  readonly stored: boolean
  readonly onSelect: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const dotClass = T3_PROVIDER_STATUS_STYLES[provider.status.key].dot
  return (
    <div
      data-slot="t3-provider-row"
      data-provider-id={provider.id}
      className={cn(
        'group relative flex min-h-16 items-center gap-3 px-3.5 py-2.5 transition-colors',
        selected ? 'bg-foreground/[0.07]' : 'hover:bg-muted/35'
      )}
    >
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        aria-label={t('t3Providers.selectProvider', 'Select {{provider}}', {
          provider: provider.label
        })}
        className="absolute inset-0 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      />
      <span
        aria-hidden
        className={cn(
          'pointer-events-none flex size-8 shrink-0 items-center justify-center rounded-lg border border-border/60 bg-background/80 shadow-2xs',
          stored && !selected && 'opacity-70'
        )}
      >
        {provider.icon}
      </span>
      <div
        className={cn(
          'pointer-events-none min-w-0 flex-1',
          stored && !selected && 'opacity-75 group-hover:opacity-100'
        )}
      >
        <div className="flex items-center gap-1.5">
          <span className="truncate text-[13px] font-medium text-foreground">{provider.label}</span>
          {provider.status.badge ? (
            <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
              {provider.status.badge}
            </span>
          ) : null}
        </div>
        <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
          <span className={cn('size-1.5 shrink-0 rounded-full', dotClass)} aria-hidden />
          <span className="truncate">
            {provider.status.headline}
            {provider.status.detail ? ` · ${provider.status.detail}` : ''}
          </span>
        </div>
      </div>
    </div>
  )
}

export function T3AgentProvidersPanel({
  providers,
  ownerKey,
  searching = false,
  isRefreshing = false,
  onRefresh
}: {
  readonly providers: readonly T3AgentProviderItem[]
  readonly ownerKey: string
  readonly searching?: boolean
  readonly isRefreshing?: boolean
  readonly onRefresh?: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const labelId = useId()
  const [initial] = useState(() => {
    try {
      return { hidden: readHiddenAccountProviders(window.localStorage, ownerKey), error: null }
    } catch (error) {
      return { hidden: DEFAULT_HIDDEN_ACCOUNT_PROVIDERS, error: String(error) }
    }
  })
  const [hidden, setHidden] = useState(initial.hidden)
  const [selected, setSelected] = useState<AccountProviderId | null>(
    () =>
      providers.find((provider) => !initial.hidden.includes(provider.id))?.id ??
      providers[0]?.id ??
      null
  )
  const [otherOpen, setOtherOpen] = useState(false)
  const settingsNavigationTarget = useAppStore((s) => s.settingsNavigationTarget)

  useEffect(() => {
    if (settingsNavigationTarget?.pane !== 'accounts' || !settingsNavigationTarget.sectionId) {
      return
    }
    const target = providers.find((provider) => provider.id === settingsNavigationTarget.sectionId)
    if (!target) {
      return
    }
    setSelected(target.id)
    if (hidden.includes(target.id)) {
      setOtherOpen(true)
    }
  }, [settingsNavigationTarget, providers, hidden])

  useEffect(() => {
    if (initial.error) {
      toast.error(
        t('accounts.providers.readError', 'Could not read your provider view preferences.'),
        { description: initial.error }
      )
    }
  }, [initial.error, t])

  const matching = providers.filter((provider) => provider.matchesSearch)
  const active = searching
    ? (matching.find((provider) => provider.id === selected) ?? matching[0])
    : (providers.find((provider) => provider.id === selected) ?? providers[0])
  const pinned = searching
    ? matching
    : providers.filter((provider) => !hidden.includes(provider.id) || provider.id === active?.id)
  const pinnedIds = new Set(pinned.map((provider) => provider.id))
  // A hidden provider promoted into the top list must leave "Other providers", or it renders twice.
  const stored = searching
    ? []
    : providers.filter((provider) => hidden.includes(provider.id) && !pinnedIds.has(provider.id))
  const activeStored = active ? hidden.includes(active.id) : false
  const readyCount = providers.filter((provider) => provider.status.key === 'ready').length

  function changeVisibility(providerId: AccountProviderId, store: boolean): void {
    const next = store ? [...hidden, providerId] : hidden.filter((id) => id !== providerId)
    try {
      writeHiddenAccountProviders(window.localStorage, ownerKey, next)
    } catch (error) {
      toast.error(
        t(
          'accounts.providers.saveError',
          'Could not save your provider view preferences. The view is unchanged.'
        ),
        { description: String(error) }
      )
      return
    }
    setHidden(next)
    if (!store) {
      setSelected(providerId)
      setOtherOpen(false)
    } else if (selected === providerId) {
      setSelected(providers.find((item) => !next.includes(item.id))?.id ?? providers[0]?.id ?? null)
    }
  }

  return (
    <section
      data-slot="t3-agent-providers-panel"
      className="@container/providers flex min-w-0 flex-col gap-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p id={labelId} className="text-xs text-muted-foreground">
            {t(
              't3Providers.summaryLine',
              '{{ready}} ready · {{total}} providers available on this host',
              { ready: readyCount, total: providers.length }
            )}
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="ghost-muted"
            size="xs"
            onClick={() => openT3UsageModal('limits')}
          >
            <BarChart3 className="size-3.5" aria-hidden />
            <span>{t('t3Providers.viewLimits', 'Usage & limits')}</span>
          </Button>
          {onRefresh ? (
            <Button
              type="button"
              variant="ghost-muted"
              size="xs"
              disabled={isRefreshing}
              onClick={onRefresh}
            >
              <RefreshCw className={cn('size-3.5', isRefreshing && 'animate-spin')} aria-hidden />
              <span>
                {isRefreshing
                  ? t('t3Providers.refreshing', 'Refreshing…')
                  : t('t3Providers.refreshStatus', 'Refresh status')}
              </span>
            </Button>
          ) : null}
        </div>
      </div>

      <div
        aria-labelledby={labelId}
        className="overflow-hidden rounded-xl border border-border/80 bg-card/30 @min-[42rem]/providers:grid @min-[42rem]/providers:min-h-[30rem] @min-[42rem]/providers:grid-cols-[16.5rem_minmax(0,1fr)]"
      >
        <div className="flex min-h-0 flex-col border-b border-border/60 bg-muted/15 @min-[42rem]/providers:border-r @min-[42rem]/providers:border-b-0">
          <div className="divide-y divide-border/50">
            {pinned.map((provider) => (
              <ProviderMasterRow
                key={provider.id}
                provider={provider}
                selected={active?.id === provider.id}
                stored={hidden.includes(provider.id)}
                onSelect={() => setSelected(provider.id)}
              />
            ))}
          </div>

          {stored.length > 0 ? (
            <div className="mt-auto border-t border-border/60">
              <Collapsible open={otherOpen} onOpenChange={setOtherOpen}>
                <CollapsibleTrigger
                  variant="summary"
                  className="min-h-10 px-3.5 text-xs text-muted-foreground"
                >
                  <span className="flex items-center gap-2">
                    <Archive className="size-3.5" aria-hidden />
                    {t('accounts.providers.other', 'Other providers ({{count}})', {
                      count: stored.length
                    })}
                  </span>
                  <ChevronDown
                    aria-hidden
                    className={cn('size-3.5 transition-transform', otherOpen && 'rotate-180')}
                  />
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <div className="divide-y divide-border/40 border-t border-border/50">
                    {stored.map((provider) => (
                      <ProviderMasterRow
                        key={provider.id}
                        provider={provider}
                        selected={active?.id === provider.id}
                        stored
                        onSelect={() => setSelected(provider.id)}
                      />
                    ))}
                  </div>
                </CollapsibleContent>
              </Collapsible>
            </div>
          ) : null}
        </div>

        <div data-provider-detail className="flex min-w-0 flex-col bg-background/60">
          {active ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 px-5 py-3.5">
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    aria-hidden
                    className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-card shadow-2xs"
                  >
                    {active.icon}
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h4 className="truncate text-sm font-semibold text-foreground">
                        {active.label}
                      </h4>
                      {active.status.badge ? (
                        <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                          {active.status.badge}
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                      <span
                        className={cn(
                          'size-1.5 shrink-0 rounded-full',
                          T3_PROVIDER_STATUS_STYLES[active.status.key].dot
                        )}
                        aria-hidden
                      />
                      <span className="truncate">
                        {active.status.headline}
                        {active.status.detail ? ` · ${active.status.detail}` : ''}
                      </span>
                    </p>
                  </div>
                </div>
                <Button
                  type="button"
                  variant="ghost-muted"
                  size="xs"
                  onClick={() => changeVisibility(active.id, !activeStored)}
                >
                  {activeStored ? (
                    <Pin className="size-3.5" aria-hidden />
                  ) : (
                    <Archive className="size-3.5" aria-hidden />
                  )}
                  <span>
                    {activeStored
                      ? t('accounts.providers.pin', 'Pin')
                      : t('accounts.providers.store', 'Store provider')}
                  </span>
                </Button>
              </div>
              <div className="min-w-0 flex-1 p-5">
                {providers.map((provider) => (
                  <ProviderDetailContent
                    key={provider.id}
                    provider={provider}
                    active={active.id === provider.id}
                    onReveal={() => setSelected(provider.id)}
                  />
                ))}
              </div>
            </>
          ) : (
            <div className="p-6 text-sm text-muted-foreground" role="status">
              {searching
                ? t('accounts.providers.noMatches', 'No matching providers.')
                : t(
                    'accounts.providers.empty',
                    'Choose a provider from Other providers, or pin one here for quick access.'
                  )}
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
