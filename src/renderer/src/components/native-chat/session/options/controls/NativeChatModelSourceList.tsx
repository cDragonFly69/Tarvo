import { Check, Crown, Layers } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { TavroProfileAvatar } from '@/components/tavro-profiles/TavroProfileAvatar'
import { getManagedAccountInlineLabel } from '../../../../../../../shared/agent-accounts/managed-account-display-names'
import type { ProviderRateLimits } from '../../../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type {
  CcSwitchNativeAccount,
  CcSwitchProvider
} from '../../../../../../../shared/cc-switch/cc-switch-types'
import { NativeChatBrandIcon } from './NativeChatModelIcon'
import { clientModelBrand } from './native-chat-model-brand'
import { detectCcsProviderBrand } from './provider-source-categories'
import { isProviderAccountAuth, isProviderApiAuth } from './provider-auth-mode'
import { getCcSwitchSourceStatusKey, PROVIDER_STATUS_STYLES } from './t3-provider-status'
import type { ModelRouteClientApp } from './use-antigravity-provider-sources'
import {
  formatProviderRateLimitsQuotaLines,
  type ProviderSourceQuotaLine
} from './provider-source-account-quota'
import {
  buildProviderSourceModelWindowGroups,
  buildProviderSourceWindowRings,
  describeProviderSourceFailure,
  formatProviderSourceResetSubtitle,
  partitionAndSortProviderSources,
  resolveProviderTierBadge,
  type ProviderSourceQuotaDisplayMode,
  type ProviderTierBadge
} from './provider-source-account-presentation'
import {
  hasMultipleAntigravityQuotaPools,
  type AntigravityQuotaFamily
} from './provider-source-quota-views'
import { ProviderSourceQuotaDisplay } from './NativeChatModelSourceQuota'

const TIER_BADGE_CLASSES: Record<ProviderTierBadge['variant'], string> = {
  ultra: 'border-amber-600/35 text-amber-700 dark:border-amber-400/35 dark:text-amber-300',
  pro: 'border-border text-muted-foreground',
  plus: 'border-teal-600/35 text-teal-700 dark:border-emerald-400/35 dark:text-emerald-300',
  team: 'border-sky-600/35 text-sky-700 dark:border-sky-400/35 dark:text-sky-300',
  free: 'border-border/80 font-medium text-muted-foreground'
}

function ProviderTierPill({ badge }: { badge: ProviderTierBadge }): React.JSX.Element {
  return (
    <span
      data-provider-tier={badge.variant}
      className={cn(
        'inline-flex shrink-0 items-center gap-0.5 rounded-[5px] border bg-transparent px-1.5 py-[2px] text-3xs leading-none font-semibold tracking-wider',
        TIER_BADGE_CLASSES[badge.variant]
      )}
    >
      {badge.variant === 'ultra' ? <Crown aria-hidden className="size-2.5 stroke-[2.1]" /> : null}
      <span>{badge.label}</span>
    </span>
  )
}

export function NativeChatModelSourceList(props: {
  heading: string
  compact?: boolean
  app?: ModelRouteClientApp
  providers: readonly CcSwitchProvider[]
  showNative?: boolean
  nativeAccount?: CcSwitchNativeAccount
  rateLimitsFor?: (provider?: CcSwitchProvider) => ProviderRateLimits | null
  quotaLinesFor?: (provider?: CcSwitchProvider) => readonly ProviderSourceQuotaLine[]
  quotaDisplayMode?: ProviderSourceQuotaDisplayMode
  onToggleQuotaDisplayMode?: () => void
  preferredQuotaFamily?: AntigravityQuotaFamily
  onSelectQuotaFamily?: (family: AntigravityQuotaFamily) => void
  onManageAccount?: () => void
  onRetryRefresh?: () => void
  selectedId?: string | null
  currentId?: string | null
  disabled: boolean
  blockUnavailable?: boolean
  onChoose: (source?: CcSwitchProvider) => void
}): React.JSX.Element {
  const t = useTranslate()
  const quotaMode: ProviderSourceQuotaDisplayMode = props.quotaDisplayMode ?? 'windows'
  const account = props.nativeAccount
  const accountLabel = account
    ? account.kind === 'account' && account.email
      ? getManagedAccountInlineLabel({ email: account.email, displayName: account.displayName })
      : account.kind === 'api-key'
        ? t('modelRoute.apiKeyAccount', 'API key configuration')
        : account.kind === 'signed-out'
          ? t('modelRoute.signedOutAccount', 'Not signed in')
          : t('modelRoute.unknownAccount', 'Account not identified')
    : null

  const iconFor = (provider?: CcSwitchProvider) => {
    if (provider?.avatarUrl) {
      return (
        <TavroProfileAvatar
          name={provider.name}
          avatarUrl={provider.avatarUrl}
          className="size-7"
        />
      )
    }
    if (!provider) {
      return props.app ? (
        <NativeChatBrandIcon brand={clientModelBrand(props.app)} size={20} />
      ) : (
        <Layers className="size-4 text-muted-foreground" />
      )
    }
    const brand = detectCcsProviderBrand(provider)
    if (brand !== 'other') {
      return <NativeChatBrandIcon brand={brand} size={20} />
    }
    if (isProviderAccountAuth(provider) && props.app) {
      return <NativeChatBrandIcon brand={clientModelBrand(props.app)} size={20} />
    }
    return <Layers className="size-4 text-muted-foreground" />
  }

  const { healthy, failed } = partitionAndSortProviderSources(props.providers, {
    currentId: props.currentId,
    rateLimitsFor: props.rateLimitsFor,
    quotaLinesFor: props.quotaLinesFor,
    t
  })

  const row = (provider?: CcSwitchProvider, isFailedRow = false) => {
    const id = provider?.id
    const selected = props.selectedId === id
    const current = props.currentId === id
    const unavailable = Boolean(provider?.unavailableReason)
    const rateLimits = props.rateLimitsFor ? props.rateLimitsFor(provider) : null
    const statusKey = getCcSwitchSourceStatusKey({
      provider,
      nativeAccount: provider ? undefined : props.nativeAccount,
      rateLimits
    })
    const statusText =
      statusKey === 'disabled'
        ? t('modelRoute.providerUnavailable', 'Unavailable')
        : statusKey === 'error'
          ? t('modelRoute.providerRefreshFailed', 'Refresh failed')
          : statusKey === 'warning'
            ? t('modelRoute.signedOutAccount', 'Not signed in')
            : statusKey === 'neutral'
              ? t('modelRoute.unknownAccount', 'Account not identified')
              : t('modelRoute.providerAvailable', 'Available')
    const quotaLines = props.quotaLinesFor
      ? props.quotaLinesFor(provider)
      : formatProviderRateLimitsQuotaLines(rateLimits, t)
    const windowRings = buildProviderSourceWindowRings(
      rateLimits,
      quotaLines,
      t,
      props.preferredQuotaFamily
    )
    const modelGroups = buildProviderSourceModelWindowGroups(rateLimits, quotaLines, t)
    const tierBadge = resolveProviderTierBadge(rateLimits?.planType ?? provider?.planType)
    const failure = describeProviderSourceFailure(rateLimits, provider?.unavailableReason, t)
    const resetSubtitle = formatProviderSourceResetSubtitle(rateLimits, windowRings, t)
    const subtitle = failure
      ? null
      : (resetSubtitle ??
        (provider?.subscription
          ? t('modelRoute.subscription', 'Subscription account')
          : !provider
            ? accountLabel
            : null))
    const quotaTooltip = quotaLines
      .map((line) => line.map((item) => `${item.label} ${item.remainingPercent}%`).join(' · '))
      .join('\n')
    const modelCount = provider?.models.length ?? 0
    const displayName = provider?.name ?? t('modelRoute.nativeSource', 'Client configuration')
    const typeTag = current
      ? { kind: 'default' as const, label: t('modelRoute.sourceTypeDefault', 'Default') }
      : provider && isProviderAccountAuth(provider)
        ? {
            kind: 'subscription' as const,
            label: t('modelRoute.sourceTypeSubscription', 'Subscription')
          }
        : provider && isProviderApiAuth(provider)
          ? { kind: 'relay' as const, label: t('modelRoute.sourceTypeRelay', 'Relay') }
          : null
    const failureAction = failure
      ? failure.action === 'reauth'
        ? props.onManageAccount
        : props.onRetryRefresh
      : undefined

    return (
      <button
        key={id ?? 'native'}
        type="button"
        className={cn(
          'flex min-h-11 w-full cursor-pointer items-start gap-2.5 rounded-xl border px-2.5 py-2 text-left transition-all disabled:pointer-events-none disabled:opacity-50',
          selected
            ? 'border-foreground/25 bg-accent/80 shadow-xs'
            : 'border-transparent hover:bg-accent/55',
          isFailedRow && 'opacity-85'
        )}
        data-provider-source-row=""
        data-provider-id={id ?? 'native'}
        data-current={selected || undefined}
        data-failed-account={isFailedRow || undefined}
        aria-pressed={selected}
        disabled={props.disabled || Boolean(props.blockUnavailable && unavailable)}
        onClick={() => props.onChoose(provider)}
      >
        <span className="relative mt-0.5 grid size-7 shrink-0 place-items-center">
          {iconFor(provider)}
          {current ? (
            <span
              aria-hidden
              className="absolute -right-0.5 -bottom-0.5 grid size-3.5 place-items-center rounded-full border-2 border-popover bg-status-success text-white"
            >
              <Check className="size-2 stroke-[3]" />
            </span>
          ) : null}
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span data-provider-source-headline="" className="flex min-w-0 items-center gap-1.5">
            <span
              data-provider-source-name=""
              className="min-w-0 flex-1 truncate text-sm leading-tight font-normal text-foreground"
              title={displayName}
            >
              {displayName}
            </span>
            {typeTag ? (
              <span
                data-provider-type-tag={typeTag.kind}
                className="inline-flex shrink-0 items-center rounded-[5px] border border-border/70 bg-muted/50 px-1.5 py-[2px] text-3xs leading-none font-medium text-muted-foreground"
              >
                {typeTag.label}
              </span>
            ) : null}
          </span>
          <span
            data-provider-source-meta=""
            className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1"
          >
            {failure ? (
              <span
                data-provider-failure-reason=""
                className="flex min-w-0 items-center gap-1 text-2xs leading-tight text-destructive"
                title={rateLimits?.error ?? failure.reason}
              >
                <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-destructive" />
                <span className="truncate">{failure.reason}</span>
              </span>
            ) : (
              <span
                data-provider-source-status=""
                className={cn(
                  'inline-flex min-w-0 shrink-0 items-center gap-1.5 text-xs leading-tight',
                  statusKey === 'error' ? 'text-destructive' : 'text-muted-foreground'
                )}
              >
                <span
                  aria-hidden
                  className={cn('size-1.5 rounded-full', PROVIDER_STATUS_STYLES[statusKey].dot)}
                />
                <span>{statusText}</span>
              </span>
            )}
            {modelCount > 0 ? (
              <span
                data-provider-source-model-count=""
                className="inline-flex shrink-0 items-center rounded-full border border-border/70 bg-muted/60 px-2 py-0.5 text-2xs leading-tight text-muted-foreground"
              >
                {t('modelRoute.modelCount', '{{count}} models', { count: modelCount })}
              </span>
            ) : null}
            {tierBadge ? <ProviderTierPill badge={tierBadge} /> : null}
            {subtitle ? (
              <span
                data-provider-source-subtitle=""
                className="min-w-0 truncate text-xs leading-tight text-muted-foreground"
                title={subtitle}
              >
                {subtitle}
              </span>
            ) : null}
          </span>
        </span>
        {windowRings.length > 0 ? (
          <span className="shrink-0 self-center">
            <ProviderSourceQuotaDisplay
              mode={quotaMode}
              windowRings={windowRings}
              modelGroups={modelGroups}
              tooltip={quotaTooltip}
            />
          </span>
        ) : failure && failureAction ? (
          <span
            role="button"
            tabIndex={0}
            className="shrink-0 self-center rounded-md border border-destructive/30 bg-destructive/10 px-2 py-0.5 text-2xs font-semibold text-destructive hover:bg-destructive/15"
            onClick={(event) => {
              event.stopPropagation()
              if (failure.action === 'reauth') {
                props.onManageAccount?.()
              } else {
                props.onRetryRefresh?.()
              }
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                event.stopPropagation()
                if (failure.action === 'reauth') {
                  props.onManageAccount?.()
                } else {
                  props.onRetryRefresh?.()
                }
              }
            }}
          >
            {failure.action === 'reauth'
              ? t('modelRoute.reauthAction', '去认证')
              : t('modelRoute.retryAction', '重试')}
          </span>
        ) : null}
      </button>
    )
  }

  const hasQuotaSorted = healthy.some((provider) => {
    const reading = props.rateLimitsFor ? props.rateLimitsFor(provider) : null
    return (
      buildProviderSourceWindowRings(reading, undefined, t, props.preferredQuotaFamily).length > 0
    )
  })
  const hasMultiPool = healthy.some((provider) =>
    hasMultipleAntigravityQuotaPools(props.rateLimitsFor ? props.rateLimitsFor(provider) : null)
  )
  const activePool: AntigravityQuotaFamily = props.preferredQuotaFamily ?? 'gemini'

  return (
    <div role="group" aria-label={props.heading} data-model-source-list="" className="space-y-1">
      <div className="flex items-center justify-between gap-2 px-2 pt-1">
        <span className="text-2xs font-semibold tracking-wide text-muted-foreground/80">
          {props.heading}
        </span>
        {hasQuotaSorted ? (
          hasMultiPool && props.onSelectQuotaFamily ? (
            <div
              role="group"
              aria-label={t('statusBar.quotaPopover.modelPools', 'Quota pools')}
              data-quota-pool-toggle={activePool}
              className="inline-flex items-center rounded-full border border-border/70 bg-muted/60 p-0.5 text-3xs"
            >
              {(
                [
                  { id: 'gemini', label: t('modelRoute.quotaFamilyGemini', 'Gemini') },
                  { id: 'claude', label: t('modelRoute.quotaFamilyClaude', 'Claude') }
                ] as const
              ).map((option) => {
                const selected = activePool === option.id
                return (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={selected}
                    data-quota-pool-option={option.id}
                    onClick={() => props.onSelectQuotaFamily?.(option.id)}
                    className={cn(
                      'cursor-pointer rounded-full px-2 py-0.5 font-medium transition-colors',
                      selected
                        ? 'bg-background text-foreground shadow-2xs'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {option.label}
                  </button>
                )
              })}
            </div>
          ) : (
            <span className="rounded-full bg-muted/70 px-1.5 py-0.5 text-3xs text-muted-foreground">
              {t('modelRoute.quotaModeWindowsShort', '5h / 7d')}
            </span>
          )
        ) : null}
      </div>
      <div className="space-y-0.5">
        {props.showNative && row()}
        {healthy.map((provider) => row(provider, false))}
      </div>
      {failed.length > 0 ? (
        <div className="mt-1.5 space-y-0.5 border-t border-dashed border-border/80 pt-1.5">
          <div className="flex items-center justify-between px-2 pb-0.5 text-2xs font-medium text-muted-foreground/80">
            <span>{t('modelRoute.failedAccountsHeading', '需处理 / 异常账号')}</span>
            <span>{failed.length}</span>
          </div>
          {failed.map((provider) => row(provider, true))}
        </div>
      ) : null}
    </div>
  )
}
