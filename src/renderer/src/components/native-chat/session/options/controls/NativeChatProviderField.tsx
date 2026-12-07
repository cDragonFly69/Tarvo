import { useEffect } from 'react'
import { ChevronDown, Info } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverArrow, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { useAppStore } from '@/store/index'
import type {
  CcSwitchNativeAccount,
  CcSwitchProvider
} from '../../../../../../../shared/cc-switch/cc-switch-types'
import { NativeChatModelIcon } from './NativeChatModelIcon'
import { NativeChatModelSources, type NativeChatSourceBrowse } from './NativeChatModelSources'
import {
  buildProviderFieldQuotaSummary,
  type ProviderFieldQuotaSummary,
  type ProviderFieldQuotaTone
} from './provider-field-quota-summary'
import { resolveProviderSourceRateLimits } from './provider-source-account-quota'
import type { ModelRouteClientApp } from './use-antigravity-provider-sources'
import type { NativeChatCcSwitchControl } from './use-native-chat-cc-switch'

const QUOTA_STALE_MS = 60_000

const BADGE_TONE_STYLES: Record<ProviderFieldQuotaTone, string> = {
  healthy: 'border-emerald-500/30 bg-emerald-500/12 text-emerald-600 dark:text-emerald-300',
  warning: 'border-amber-500/35 bg-amber-500/14 text-amber-700 dark:text-amber-300',
  critical: 'border-destructive/40 bg-destructive/14 text-destructive',
  neutral: 'border-border/80 bg-muted/55 text-muted-foreground'
}

const BAR_TONE_STYLES: Record<Exclude<ProviderFieldQuotaTone, 'neutral'>, string> = {
  healthy: 'bg-gradient-to-r from-sky-400 to-emerald-400',
  warning: 'bg-gradient-to-r from-amber-400 to-orange-500',
  critical: 'bg-destructive'
}

export function NativeChatProviderField(props: {
  icon: React.ReactNode
  label: string
  accessibleName: string
  disabled: boolean
  disabledReason: string | null
  open: boolean
  onOpenChange: (open: boolean) => void
  quota?: ProviderFieldQuotaSummary | null
  children: React.ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  const help = t(
    'modelRoute.providerHelp',
    'API providers and subscription accounts configured in CC Switch.'
  )
  const quota = props.quota
  const quotaFooter = quota ? (
    <div data-provider-field-quota={quota.tone} className="grid min-w-0 gap-1 px-0.5">
      {quota.progressPercent !== null && quota.tone !== 'neutral' ? (
        <div
          aria-hidden
          className="h-1 w-full overflow-hidden rounded-full bg-muted/80 dark:bg-muted/60"
        >
          <div
            className={cn(
              'h-full rounded-full transition-[width] duration-200',
              BAR_TONE_STYLES[quota.tone]
            )}
            style={{ width: `${quota.progressPercent}%` }}
          />
        </div>
      ) : null}
      <div
        className={cn(
          'flex min-w-0 items-center justify-between gap-1.5 text-2xs leading-tight tabular-nums',
          quota.tone === 'critical'
            ? 'text-destructive'
            : quota.tone === 'warning'
              ? 'text-amber-700 dark:text-amber-300'
              : 'text-muted-foreground'
        )}
      >
        <span className="min-w-0 truncate">{quota.leftLabel}</span>
        {quota.rightLabel ? <span className="shrink-0">{quota.rightLabel}</span> : null}
      </div>
    </div>
  ) : null

  return (
    <div data-provider-field className="grid w-38 min-w-0 shrink-0 content-start gap-1.5 sm:w-44">
      <div className="flex min-h-5 items-center justify-between gap-1.5 text-xs font-medium text-chat-foreground">
        <div className="flex min-w-0 items-center gap-1">
          <span className="truncate">{t('modelRoute.provider', 'Provider')}</span>
          <Tooltip>
            <TooltipTrigger asChild>
              <span
                role="img"
                aria-label={help}
                className="grid size-4.5 shrink-0 place-items-center rounded-md text-muted-foreground hover:text-foreground"
              >
                <Info aria-hidden className="size-3.5" strokeWidth={1.6} />
              </span>
            </TooltipTrigger>
            <TooltipContent side="top">{props.disabledReason ?? help}</TooltipContent>
          </Tooltip>
        </div>
        {quota ? (
          <span
            data-provider-quota-badge={quota.tone}
            className={cn(
              'shrink-0 rounded-full border px-1.5 py-0.25 text-2xs leading-tight font-semibold tabular-nums',
              BADGE_TONE_STYLES[quota.tone]
            )}
          >
            {quota.headerBadge}
          </span>
        ) : null}
      </div>
      <Popover
        open={props.open}
        onOpenChange={(next) => props.onOpenChange(next && !props.disabled)}
      >
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label={props.accessibleName}
            aria-disabled={props.disabled || undefined}
            className={cn(
              'h-9 w-full min-w-0 justify-start gap-2 rounded-lg px-2.5 text-xs font-medium transition-all',
              props.open
                ? 'border-foreground/30 bg-accent text-foreground shadow-xs'
                : 'border-border/80 bg-muted/40 hover:bg-muted/70'
            )}
          >
            <span className="grid shrink-0 place-items-center">{props.icon}</span>
            <span className="min-w-0 flex-1 truncate text-left">{props.label}</span>
            <ChevronDown
              aria-hidden
              className={cn(
                'size-3.5 shrink-0 text-muted-foreground transition-transform duration-200',
                props.open && 'rotate-180'
              )}
            />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          data-source-picker
          tone="source-picker"
          align="start"
          side="top"
          sideOffset={12}
          collisionPadding={8}
          onOpenAutoFocus={(event) => event.preventDefault()}
          className="flex max-h-(--radix-popover-content-available-height) w-96 max-w-(--radix-popover-content-available-width) flex-col overflow-visible border-border/80 bg-popover/98 shadow-2xl backdrop-blur-xl"
        >
          {props.children}
          <PopoverArrow className="fill-popover" width={14} height={7} />
        </PopoverContent>
      </Popover>
      {quotaFooter && quota && quota.tooltipLines.length > 0 ? (
        <Tooltip>
          <TooltipTrigger asChild>{quotaFooter}</TooltipTrigger>
          <TooltipContent side="bottom" className="space-y-0.5 text-xs tabular-nums">
            {quota.tooltipLines.map((line) => (
              <div key={line}>{line}</div>
            ))}
          </TooltipContent>
        </Tooltip>
      ) : (
        quotaFooter
      )}
    </div>
  )
}

function resolveDisplayedProvider(props: {
  control: NativeChatCcSwitchControl
  alternate: { providers: readonly CcSwitchProvider[] }
  codex?: { providers: readonly CcSwitchProvider[] }
  antigravity: { providers: readonly CcSwitchProvider[] }
  effectiveApp: ModelRouteClientApp
  sourceBrowse: NativeChatSourceBrowse | null
}): CcSwitchProvider | undefined {
  const { control, alternate, codex, antigravity, effectiveApp, sourceBrowse } = props
  if (sourceBrowse) {
    if (!sourceBrowse.providerId) {
      return undefined
    }
    const pool =
      effectiveApp === 'antigravity'
        ? antigravity.providers
        : effectiveApp === control.app
          ? control.providers
          : effectiveApp === 'codex' && !control.app
            ? (codex?.providers ?? [])
            : alternate.providers
    return pool.find((entry) => entry.id === sourceBrowse.providerId)
  }
  if (effectiveApp === 'antigravity') {
    return antigravity.providers.find((entry) => entry.current) ?? antigravity.providers[0]
  }
  const routeId = control.selection?.route?.providerId
  return routeId ? control.providers.find((entry) => entry.id === routeId) : undefined
}

export function NativeChatOptionProviderControl(props: {
  control: NativeChatCcSwitchControl
  alternate: { providers: readonly CcSwitchProvider[]; error: string | null }
  codex?: { providers: readonly CcSwitchProvider[]; error: string | null }
  antigravity: {
    providers: readonly CcSwitchProvider[]
    nativeAccount?: CcSwitchNativeAccount
    activeProviderId?: string
    error: string | null
  }
  currentApp: ModelRouteClientApp
  selectedClient?: ModelRouteClientApp
  currentModel?: string
  modelLabel: string
  sourceLabel: string
  accessibleName: string
  sourceBrowse: NativeChatSourceBrowse | null
  reason: string | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onBrowse: (target: NativeChatSourceBrowse) => Promise<void>
  onRefresh: () => void
  onManageAccount?: (app: ModelRouteClientApp) => void
}): React.JSX.Element {
  const t = useTranslate()
  const rateLimits = useAppStore((state) => state.rateLimits)
  const settings = useAppStore((state) => state.settings)
  const refreshRateLimits = useAppStore((state) => state.refreshRateLimits)
  const effectiveApp = props.sourceBrowse?.app ?? props.selectedClient ?? props.currentApp
  const displayedProvider = resolveDisplayedProvider({ ...props, effectiveApp })
  const nativeAccount =
    effectiveApp === 'antigravity'
      ? props.antigravity.nativeAccount
      : effectiveApp === props.currentApp
        ? props.control.selection?.nativeAccount
        : undefined
  const quota = buildProviderFieldQuotaSummary({
    app: effectiveApp,
    provider: displayedProvider,
    nativeAccount,
    reading: resolveProviderSourceRateLimits({
      app: effectiveApp,
      provider: displayedProvider,
      rateLimits,
      settings
    }),
    currentModel: props.currentModel,
    t
  })
  useEffect(() => {
    const active = rateLimits[effectiveApp]
    if (!active || active.status === 'idle' || Date.now() - active.updatedAt > QUOTA_STALE_MS) {
      void refreshRateLimits()
    }
    // Refresh once on popover mount when the active reading is idle or stale.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    <NativeChatProviderField
      icon={
        <NativeChatModelIcon
          model={props.selectedClient === 'antigravity' ? 'gemini-4-neon' : props.currentModel}
          label={props.selectedClient === 'antigravity' ? 'Gemini' : props.modelLabel}
          size={14}
        />
      }
      label={props.sourceLabel}
      accessibleName={props.accessibleName}
      disabled={false}
      disabledReason={props.reason}
      open={props.open}
      onOpenChange={props.onOpenChange}
      quota={quota}
    >
      <NativeChatModelSources
        control={props.control}
        alternate={props.alternate}
        codex={props.codex}
        antigravity={props.antigravity}
        currentApp={props.currentApp}
        selectedBrowse={props.sourceBrowse}
        brand={
          props.sourceBrowse?.brand ??
          (props.selectedClient === 'antigravity' ? 'google' : undefined)
        }
        reason={props.reason}
        onBrowse={props.onBrowse}
        onRefresh={props.onRefresh}
        onManageAccount={props.onManageAccount}
      />
    </NativeChatProviderField>
  )
}
