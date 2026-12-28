import { useEffect, useEffectEvent, useState } from 'react'
import { ExternalLink, Plus, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { useAppStore } from '@/store/index'
import type {
  CcSwitchNativeAccount,
  CcSwitchProvider
} from '../../../../../../../shared/cc-switch/cc-switch-types'
import type { NativeChatCcSwitchControl } from './use-native-chat-cc-switch'
import { NativeChatModelSourceList } from './NativeChatModelSourceList'
import { NativeChatModelSourceNav } from './NativeChatModelSourceNav'
import { clientModelBrand, type NativeChatModelBrand } from './native-chat-model-brand'
import type { ModelRouteClientApp } from './use-antigravity-provider-sources'
import {
  buildProviderSourceCategories,
  defaultProviderSourceCategory,
  detectCcsProviderBrand,
  filterClientGroupsForCategory,
  type ProviderSourceCategoryId,
  type ProviderSourceClientGroup
} from './provider-source-categories'
import { resolveProviderSourceRateLimits } from './provider-source-account-quota'
import { isProviderAccountAuth, resolveSessionProviderDisplay } from './provider-auth-mode'
import {
  resolveAntigravityQuotaFamily,
  type AntigravityQuotaFamily
} from './provider-source-quota-views'

export type NativeChatSourceBrowse = {
  app: ModelRouteClientApp
  providerId?: string
  brand?: NativeChatModelBrand
}

const AUTO_REFRESH_STALE_MS = 60_000

export function providerSourceClientGroups(args: {
  currentApp: ModelRouteClientApp
  controlProviders: readonly CcSwitchProvider[]
  controlNativeAccount?: CcSwitchNativeAccount
  alternateProviders: readonly CcSwitchProvider[]
  codexProviders: readonly CcSwitchProvider[]
  antigravityProviders: readonly CcSwitchProvider[]
  antigravityNativeAccount?: CcSwitchNativeAccount
  dshProviders?: readonly CcSwitchProvider[]
}): ProviderSourceClientGroup[] {
  const shouldShowNative = (providers: readonly CcSwitchProvider[]): boolean =>
    !providers.some((entry) => isProviderAccountAuth(entry))
  const antigravityGroup: ProviderSourceClientGroup = {
    app: 'antigravity',
    providers: args.antigravityProviders,
    nativeAccount: args.antigravityNativeAccount,
    showNative: args.antigravityProviders.length === 0
  }
  const codexGroup: ProviderSourceClientGroup = {
    app: 'codex',
    providers: args.codexProviders,
    showNative: shouldShowNative(args.codexProviders)
  }
  const claudeFromAlternate: ProviderSourceClientGroup = {
    app: 'claude',
    providers: args.alternateProviders,
    showNative: shouldShowNative(args.alternateProviders)
  }
  const withDsh = (groups: ProviderSourceClientGroup[]): ProviderSourceClientGroup[] => {
    const dshProviders = args.dshProviders ?? []
    if (dshProviders.length === 0) {
      return groups
    }
    const dshGroup: ProviderSourceClientGroup = {
      app: 'dsh',
      providers: dshProviders,
      showNative: true
    }
    const index = groups.findIndex((group) => group.app === 'dsh')
    if (index === -1) {
      return [...groups, dshGroup]
    }
    return groups.map((group, position) => (position === index ? dshGroup : group))
  }
  if (args.currentApp === 'dsh' || args.currentApp === 'grok') {
    return withDsh([
      { app: args.currentApp, providers: [], showNative: true },
      codexGroup,
      claudeFromAlternate,
      antigravityGroup
    ])
  }
  if (args.currentApp === 'antigravity') {
    return withDsh([antigravityGroup, codexGroup, claudeFromAlternate])
  }
  return withDsh([
    {
      app: args.currentApp,
      providers: args.controlProviders,
      nativeAccount: args.controlNativeAccount,
      showNative: shouldShowNative(args.controlProviders)
    },
    {
      app: args.currentApp === 'codex' ? 'claude' : 'codex',
      providers: args.alternateProviders,
      showNative: shouldShowNative(args.alternateProviders)
    },
    antigravityGroup
  ])
}

export function NativeChatModelSources(props: {
  control: NativeChatCcSwitchControl
  alternate: { providers: readonly CcSwitchProvider[]; error: string | null }
  codex?: { providers: readonly CcSwitchProvider[]; error: string | null }
  antigravity?: {
    providers: readonly CcSwitchProvider[]
    nativeAccount?: CcSwitchNativeAccount
    activeProviderId?: string
    error: string | null
  }
  currentApp: ModelRouteClientApp
  currentModel?: string
  selectedBrowse?: NativeChatSourceBrowse | null
  reason?: string | null
  onBrowse: (target: NativeChatSourceBrowse) => Promise<void>
  onRefresh: () => void
  onManageAccount?: (app: ModelRouteClientApp) => void
  brand?: NativeChatModelBrand
  dshProviders?: readonly CcSwitchProvider[]
}) {
  const t = useTranslate()
  const rateLimits = useAppStore((state) => state.rateLimits)
  const settings = useAppStore((state) => state.settings)
  const refreshRateLimits = useAppStore((state) => state.refreshRateLimits)
  const fetchInactiveClaudeAccountUsage = useAppStore(
    (state) => state.fetchInactiveClaudeAccountUsage
  )
  const fetchInactiveCodexAccountUsage = useAppStore(
    (state) => state.fetchInactiveCodexAccountUsage
  )
  const [saving, setSaving] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [selectedCategory, setSelectedCategory] = useState<ProviderSourceCategoryId | null>(null)
  const [prevBrand, setPrevBrand] = useState(props.brand)
  if (props.brand !== prevBrand) {
    setPrevBrand(props.brand)
    setSelectedCategory(null)
  }
  const [poolOverride, setPoolOverride] = useState<{
    model: string | undefined
    pool: AntigravityQuotaFamily
  } | null>(null)
  const defaultAntigravityPool = resolveAntigravityQuotaFamily(props.currentModel)
  const activeAntigravityPool =
    poolOverride && poolOverride.model === props.currentModel
      ? poolOverride.pool
      : defaultAntigravityPool

  const refreshOnOpen = useEffectEvent(() => {
    void fetchInactiveClaudeAccountUsage()
    void fetchInactiveCodexAccountUsage()
    const now = Date.now()
    const activeSnapshots = [rateLimits.codex, rateLimits.claude, rateLimits.antigravity]
    const needsRefresh = activeSnapshots.some(
      (snapshot) =>
        !snapshot ||
        snapshot.status === 'idle' ||
        snapshot.status === 'error' ||
        now - snapshot.updatedAt > AUTO_REFRESH_STALE_MS
    )
    if (needsRefresh) {
      void refreshRateLimits()
    }
  })
  useEffect(() => {
    refreshOnOpen()
  }, [])

  const clients = providerSourceClientGroups({
    currentApp: props.currentApp,
    controlProviders: props.control.providers,
    controlNativeAccount: props.control.selection?.nativeAccount,
    alternateProviders: props.alternate.providers,
    codexProviders: props.codex?.providers ?? props.control.providers,
    antigravityProviders: props.antigravity?.providers ?? [],
    antigravityNativeAccount: props.antigravity?.nativeAccount,
    dshProviders: props.dshProviders
  })
  const categories = buildProviderSourceCategories(clients)
  const activeCategory: ProviderSourceCategoryId =
    selectedCategory && categories.some((category) => category.id === selectedCategory)
      ? selectedCategory
      : defaultProviderSourceCategory(categories, {
          brand: props.brand,
          app: props.currentApp
        })
  const visibleClients = filterClientGroupsForCategory(clients, activeCategory)
  const sourceError = [
    ...new Set([props.control.error, props.alternate.error].filter(Boolean))
  ].join('\n')
  const triggerRefresh = () => {
    props.onRefresh()
    setRefreshing(true)
    void Promise.allSettled([
      refreshRateLimits(),
      fetchInactiveClaudeAccountUsage(),
      fetchInactiveCodexAccountUsage()
    ]).finally(() => setRefreshing(false))
  }
  const { effectiveProviderId } = resolveSessionProviderDisplay({
    selection: props.control.selection,
    currentClientApp: props.currentApp,
    providers: props.control.providers,
    antigravityActiveProviderId: props.antigravity?.activeProviderId,
    antigravityProviders: props.antigravity?.providers
  })
  const group = (client: ProviderSourceClientGroup) => {
    const { app, providers, nativeAccount, showNative } = client
    const current = app === props.currentApp
    const currentId = current
      ? effectiveProviderId
      : app === 'antigravity' && effectiveProviderId?.startsWith('antigravity-account:')
        ? effectiveProviderId
        : null
    const selectedId = props.selectedBrowse
      ? props.selectedBrowse.app === app ||
        (app === 'antigravity' &&
          props.selectedBrowse.providerId?.startsWith('antigravity-account:'))
        ? props.selectedBrowse.providerId
        : null
      : currentId
    const heading =
      activeCategory === 'antigravity' && app !== 'antigravity'
        ? t('modelRoute.ccSwitchGeminiGroup', 'CC Switch · Gemini')
        : activeCategory === 'dsh' && app !== 'dsh'
          ? t('modelRoute.ccSwitchDeepSeekGroup', 'CC Switch · DeepSeek')
          : app === 'claude'
            ? t('modelRoute.claudeClient', 'Claude Code')
            : app === 'antigravity'
              ? t('modelRoute.antigravityClient', 'Gemini · Antigravity')
              : app === 'dsh'
                ? 'DeepSeek Harness'
                : app === 'grok'
                  ? 'Grok'
                  : t('modelRoute.codexClient', 'Codex')
    return (
      <div key={app} data-source-client={app}>
        <NativeChatModelSourceList
          app={app}
          heading={heading}
          providers={providers}
          showNative={showNative}
          nativeAccount={nativeAccount}
          rateLimitsFor={(provider) =>
            resolveProviderSourceRateLimits({ app, provider, rateLimits, settings })
          }
          quotaDisplayMode="windows"
          preferredQuotaFamily={app === 'antigravity' ? activeAntigravityPool : undefined}
          onSelectQuotaFamily={
            app === 'antigravity'
              ? (pool) => setPoolOverride({ model: props.currentModel, pool })
              : undefined
          }
          onManageAccount={props.onManageAccount ? () => props.onManageAccount?.(app) : undefined}
          onRetryRefresh={triggerRefresh}
          currentId={currentId}
          selectedId={selectedId}
          disabled={saving || props.control.busy}
          blockUnavailable
          onChoose={(provider) => {
            setSaving(true)
            setError(null)
            const providerBrand = provider ? detectCcsProviderBrand(provider) : undefined
            const fallbackBrand =
              app !== props.currentApp || !provider || isProviderAccountAuth(provider)
                ? clientModelBrand(app)
                : props.brand
            void props
              .onBrowse({
                app,
                providerId: provider?.id,
                brand:
                  app === 'antigravity'
                    ? 'google'
                    : providerBrand && providerBrand !== 'other'
                      ? providerBrand
                      : fallbackBrand
              })
              .catch((cause: unknown) =>
                setError(cause instanceof Error ? cause.message : String(cause))
              )
              .finally(() => setSaving(false))
          }}
        />
      </div>
    )
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border/60 px-3.5 py-2.5">
        <span className="text-sm font-semibold text-foreground">
          {t('modelRoute.selectProvider', 'Select Provider')}
        </span>
        <div className="flex items-center gap-1">
          {props.onManageAccount ? (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
              onClick={() => props.onManageAccount?.(props.currentApp)}
            >
              <span>{t('modelRoute.manageProviders', 'Manage providers')}</span>
              <ExternalLink aria-hidden className="size-3" />
            </Button>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            disabled={refreshing}
            aria-label={t('modelRoute.refreshSources', 'Refresh model sources')}
            className="text-muted-foreground hover:text-foreground"
            onClick={triggerRefresh}
          >
            <RefreshCw aria-hidden className={cn('size-3', refreshing && 'animate-spin')} />
          </Button>
        </div>
      </div>
      {!props.control.selection?.canChange && props.reason && (
        <div
          role="status"
          data-source-locked-notice=""
          className="shrink-0 border-b border-border/60 bg-muted/55 px-3.5 py-2 text-xs text-muted-foreground"
        >
          {props.reason}
        </div>
      )}
      <NativeChatModelSourceNav
        categories={categories}
        selected={activeCategory}
        busy={saving || props.control.busy}
        onSelect={setSelectedCategory}
      />
      <div className="flex max-h-[min(24rem,55vh)] min-h-0 flex-1 flex-col overflow-hidden">
        <div
          key={`${props.currentApp}:${activeCategory}`}
          data-source-list-scroll=""
          role="group"
          aria-label={t('modelRoute.sources', 'API providers and subscriptions')}
          className="min-h-0 min-w-0 flex-1 space-y-2 overflow-y-auto overscroll-contain px-2 pt-2.5 pb-2 scroll-pt-2 scrollbar-sleek"
        >
          <div
            role="group"
            aria-label={t('modelRoute.clients', 'AI clients')}
            className="space-y-2.5"
          >
            {visibleClients.map((client) => group(client))}
          </div>
          {sourceError && (
            <p className="px-2 text-xs text-destructive" role="alert">
              {t('modelRoute.sourceError', 'Model source: {{error}}', { error: sourceError })}
            </p>
          )}
          {error && (
            <p className="px-2 text-xs text-destructive" role="alert">
              {error}
            </p>
          )}
        </div>
      </div>
      {props.onManageAccount ? (
        <div className="shrink-0 border-t border-border/60 p-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-9 w-full justify-center gap-1.5 rounded-lg border border-dashed border-border/70 text-xs font-medium text-muted-foreground hover:border-border hover:bg-accent/60 hover:text-foreground"
            onClick={() => props.onManageAccount?.(props.currentApp)}
          >
            <Plus aria-hidden className="size-3.5" />
            <span>{t('modelRoute.addProviderOrAccount', 'Add provider or sign in')}</span>
          </Button>
        </div>
      ) : null}
    </div>
  )
}
