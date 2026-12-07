import { Check, Layers } from 'lucide-react'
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
import { getCcSwitchSourceStatusKey, PROVIDER_STATUS_STYLES } from './t3-provider-status'
import type { ModelRouteClientApp } from './use-antigravity-provider-sources'
import {
  formatProviderRateLimitsQuotaLines,
  formatProviderSourceQuotaNumbers,
  type ProviderSourceQuotaLine
} from './provider-source-account-quota'

const QUOTA_NUMBER_TONE_CLASS = {
  healthy: 'text-emerald-600 dark:text-emerald-400',
  warning: 'text-amber-600 dark:text-amber-400',
  urgent: 'text-red-600 dark:text-red-400'
} as const

export function NativeChatModelSourceList(props: {
  heading: string
  app?: ModelRouteClientApp
  providers: readonly CcSwitchProvider[]
  showNative?: boolean
  nativeAccount?: CcSwitchNativeAccount
  rateLimitsFor?: (provider?: CcSwitchProvider) => ProviderRateLimits | null
  quotaLinesFor?: (provider?: CcSwitchProvider) => readonly ProviderSourceQuotaLine[]
  onManageAccount?: () => void
  selectedId?: string | null
  currentId?: string | null
  disabled: boolean
  blockUnavailable?: boolean
  onChoose: (source?: CcSwitchProvider) => void
}): React.JSX.Element {
  const t = useTranslate()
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
          className="size-6"
        />
      )
    }
    if (!provider) {
      return props.app ? (
        <NativeChatBrandIcon brand={clientModelBrand(props.app)} size={18} />
      ) : (
        <Layers className="size-4 text-muted-foreground" />
      )
    }
    const brand = detectCcsProviderBrand(provider)
    if (brand !== 'other') {
      return <NativeChatBrandIcon brand={brand} size={18} />
    }
    if (props.app === 'antigravity') {
      return <NativeChatBrandIcon brand="google" size={18} />
    }
    return <Layers className="size-4 text-muted-foreground" />
  }

  const row = (provider?: CcSwitchProvider) => {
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
    const subtitle = provider?.subscription
      ? t('modelRoute.subscription', 'Subscription account')
      : !provider
        ? accountLabel
        : null
    const quotaLines = props.quotaLinesFor
      ? props.quotaLinesFor(provider)
      : formatProviderRateLimitsQuotaLines(rateLimits, t)
    const quotaNumbers = props.quotaLinesFor
      ? quotaLines
          .flat()
          .slice(0, 2)
          .map((item) => ({
            remainingPercent: item.remainingPercent,
            tone:
              item.remainingPercent <= 15
                ? ('urgent' as const)
                : item.remainingPercent <= 35
                  ? ('warning' as const)
                  : ('healthy' as const),
            label: item.label
          }))
      : formatProviderSourceQuotaNumbers(rateLimits, t)
    const quotaTooltip = quotaLines
      .map((line) => line.map((item) => `${item.label} ${item.remainingPercent}%`).join(' · '))
      .join('\n')
    const modelCount = provider?.models.length ?? 0
    return (
      <button
        key={id ?? 'native'}
        type="button"
        className={cn(
          'flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 text-left transition-all disabled:pointer-events-none disabled:opacity-50',
          selected
            ? 'border-foreground/25 bg-accent/80 shadow-xs'
            : 'border-transparent hover:bg-accent/55'
        )}
        data-current={selected || undefined}
        aria-pressed={selected}
        disabled={props.disabled || Boolean(props.blockUnavailable && unavailable)}
        onClick={() => props.onChoose(provider)}
      >
        <span className="grid size-6 shrink-0 place-items-center">{iconFor(provider)}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm leading-tight font-medium text-foreground">
            {provider?.name ?? t('modelRoute.nativeSource', 'Client configuration')}
          </span>
          {subtitle && (
            <span className="mt-0.5 block truncate text-2xs leading-tight text-muted-foreground">
              {subtitle}
            </span>
          )}
        </span>
        {quotaNumbers.length > 0 ? (
          <span
            data-provider-source-quota-numbers=""
            title={quotaTooltip || undefined}
            className="inline-flex shrink-0 items-center gap-1 text-xs font-medium tabular-nums"
          >
            {quotaNumbers.map((item, idx) => (
              <span key={item.label} className="inline-flex items-center gap-1">
                {idx > 0 ? <span className="text-muted-foreground/50">/</span> : null}
                <span className={QUOTA_NUMBER_TONE_CLASS[item.tone]}>{item.remainingPercent}%</span>
              </span>
            ))}
          </span>
        ) : (
          <span
            className={cn(
              'inline-flex shrink-0 items-center gap-1.5 text-xs',
              statusKey === 'error' ? 'text-destructive' : 'text-muted-foreground'
            )}
            title={statusKey === 'error' ? (rateLimits?.error ?? undefined) : undefined}
          >
            <span
              aria-hidden
              className={cn('size-1.5 rounded-full', PROVIDER_STATUS_STYLES[statusKey].dot)}
            />
            <span>{statusText}</span>
          </span>
        )}
        {current ? (
          <Check className="size-4 shrink-0 text-foreground" />
        ) : modelCount > 0 ? (
          <span className="shrink-0 rounded-full border border-border/70 bg-muted/60 px-2 py-0.5 text-2xs leading-tight text-muted-foreground">
            {t('modelRoute.modelCount', '{{count}} models', { count: modelCount })}
          </span>
        ) : null}
      </button>
    )
  }
  return (
    <div role="group" aria-label={props.heading} className="space-y-1">
      <div className="px-2 pt-1 text-2xs font-semibold tracking-wide text-muted-foreground/80">
        {props.heading}
      </div>
      <div className="space-y-0.5">
        {props.showNative && row()}
        {props.providers.map(row)}
      </div>
    </div>
  )
}
