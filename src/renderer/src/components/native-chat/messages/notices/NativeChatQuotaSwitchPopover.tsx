import { useId } from 'react'
import { Plus, RotateCw, Search, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { QuotaSwitchAccountsTab } from './QuotaSwitchAccountsTab'
import { QuotaSwitchModelsTab } from './QuotaSwitchModelsTab'
import type {
  QuotaSwitchAccountItem,
  QuotaSwitchModelItem,
  QuotaSwitchTab
} from './quota-switch-model'
import { useQuotaSwitchState } from './use-quota-switch-state'

export type NativeChatQuotaSwitchPopoverProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  activeTab: QuotaSwitchTab
  onTabChange: (tab: QuotaSwitchTab) => void
  anchor?: React.ReactNode
  accounts?: readonly QuotaSwitchAccountItem[]
  models?: readonly QuotaSwitchModelItem[]
  onRetry?: () => void
  onRefreshQuota?: () => Promise<void> | void
  onAddAccount?: () => void
}

export function NativeChatQuotaSwitchPopover({
  open,
  onOpenChange,
  activeTab,
  onTabChange,
  anchor,
  accounts,
  models,
  onRetry,
  onRefreshQuota,
  onAddAccount
}: NativeChatQuotaSwitchPopoverProps): React.JSX.Element {
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      {anchor ? <PopoverAnchor asChild>{anchor}</PopoverAnchor> : null}
      <PopoverContent
        align="start"
        side="bottom"
        sideOffset={6}
        className="w-[380px] max-w-[calc(100vw-2rem)] rounded-xl border border-border/80 bg-popover p-0 text-popover-foreground shadow-[0_16px_36px_rgba(0,0,0,0.18)] dark:shadow-[0_20px_44px_rgba(0,0,0,0.45)]"
      >
        {open ? (
          <QuotaSwitchPopoverBody
            activeTab={activeTab}
            onTabChange={onTabChange}
            onClose={() => onOpenChange(false)}
            accounts={accounts}
            models={models}
            onRetry={onRetry}
            onRefreshQuota={onRefreshQuota}
            onAddAccount={onAddAccount}
          />
        ) : null}
      </PopoverContent>
    </Popover>
  )
}

function QuotaSwitchPopoverBody({
  activeTab,
  onTabChange,
  onClose,
  accounts,
  models,
  onRetry,
  onRefreshQuota,
  onAddAccount
}: {
  activeTab: QuotaSwitchTab
  onTabChange: (tab: QuotaSwitchTab) => void
  onClose: () => void
  accounts?: readonly QuotaSwitchAccountItem[]
  models?: readonly QuotaSwitchModelItem[]
  onRetry?: () => void
  onRefreshQuota?: () => Promise<void> | void
  onAddAccount?: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const autoRetryId = useId()
  const {
    searchQuery,
    setSearchQuery,
    setSelectedId,
    autoRetry,
    setAutoRetry,
    refreshing,
    submitting,
    switchError,
    recommendedId,
    filteredAccounts,
    modelGroups,
    effectiveSelectedId,
    handleRefresh,
    handleAddAccount,
    handleConfirm,
    handleKeyDown
  } = useQuotaSwitchState({
    activeTab,
    onClose,
    accounts,
    models,
    onRetry,
    onRefreshQuota,
    onAddAccount
  })

  return (
    <div
      data-quota-switch-popover=""
      onKeyDown={handleKeyDown}
      className="flex flex-col overflow-hidden"
    >
      <div className="flex items-start justify-between gap-2 border-b border-border/60 px-3.5 py-2.5">
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold leading-tight text-foreground">
            {t('components.native-chat.quotaSwitch.title', 'Current account out of quota')}
          </h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {t(
              'components.native-chat.quotaSwitch.subtitle',
              'Choose an available account or switch to another model to continue'
            )}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            data-no-enter-confirm="true"
            aria-label={t('components.native-chat.quotaSwitch.refreshQuota', 'Refresh quota')}
            title={t('components.native-chat.quotaSwitch.refreshQuota', 'Refresh quota')}
            onClick={() => void handleRefresh()}
            disabled={refreshing}
            className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          >
            <RotateCw aria-hidden="true" className={cn('size-3.5', refreshing && 'animate-spin')} />
          </button>
          <button
            type="button"
            data-no-enter-confirm="true"
            aria-label={t('components.native-chat.quotaSwitch.close', 'Close')}
            title={t('components.native-chat.quotaSwitch.close', 'Close')}
            onClick={onClose}
            className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X aria-hidden="true" className="size-3.5" />
          </button>
        </div>
      </div>

      <div className="space-y-2 border-b border-border/50 px-3.5 py-2.5">
        <div
          role="tablist"
          aria-label={t('components.native-chat.quotaSwitch.switchMode', 'Switch mode')}
          className="grid grid-cols-2 rounded-lg bg-muted/70 p-0.5"
        >
          <button
            type="button"
            role="tab"
            data-no-enter-confirm="true"
            aria-selected={activeTab === 'accounts'}
            onClick={() => {
              onTabChange('accounts')
              setSelectedId(null)
            }}
            className={cn(
              'rounded-md px-2.5 py-1 text-xs font-medium transition-all duration-150',
              activeTab === 'accounts'
                ? 'bg-background text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            {t('components.native-chat.quotaSwitch.tabAccounts', 'Switch account')}
          </button>
          <button
            type="button"
            role="tab"
            data-no-enter-confirm="true"
            aria-selected={activeTab === 'models'}
            onClick={() => {
              onTabChange('models')
              setSelectedId(null)
            }}
            className={cn(
              'rounded-md px-2.5 py-1 text-xs font-medium transition-all duration-150',
              activeTab === 'models'
                ? 'bg-background text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            {t('components.native-chat.quotaSwitch.tabModels', 'Switch model')}
          </button>
        </div>

        <div className="relative flex items-center">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-2.5 size-3.5 text-muted-foreground"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder={t(
              'components.native-chat.quotaSwitch.searchPlaceholder',
              'Search accounts, models, or providers...'
            )}
            className="h-8 w-full rounded-lg border border-border/70 bg-background/70 pl-8 pr-7 text-xs text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring/20"
          />
          {searchQuery ? (
            <button
              type="button"
              data-no-enter-confirm="true"
              aria-label={t('components.native-chat.quotaSwitch.clearSearch', 'Clear search')}
              onClick={() => setSearchQuery('')}
              className="absolute right-2 inline-flex size-4 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground"
            >
              <X aria-hidden="true" className="size-3" />
            </button>
          ) : null}
        </div>
      </div>

      <div className="max-h-[260px] overflow-y-auto px-2 py-2 scrollbar-sleek">
        {activeTab === 'accounts' ? (
          <QuotaSwitchAccountsTab
            accounts={filteredAccounts}
            recommendedId={recommendedId}
            effectiveSelectedId={effectiveSelectedId}
            searchQuery={searchQuery}
            onSelectAccount={setSelectedId}
          />
        ) : (
          <QuotaSwitchModelsTab
            modelGroups={modelGroups}
            effectiveSelectedId={effectiveSelectedId}
            searchQuery={searchQuery}
            onSelectModel={setSelectedId}
          />
        )}
      </div>

      {activeTab === 'accounts' ? (
        <div className="flex items-center justify-between gap-2 border-t border-border/50 px-3.5 py-1.5 text-[11px] text-muted-foreground">
          <button
            type="button"
            data-no-enter-confirm="true"
            onClick={handleAddAccount}
            className="inline-flex items-center gap-1 rounded-sm font-medium text-primary transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Plus aria-hidden="true" className="size-3" />
            {t('components.native-chat.quotaSwitch.addAccount', 'Add new account')}
          </button>
          <span className="truncate text-[10px] text-muted-foreground/75">
            {t(
              'components.native-chat.quotaSwitch.keyboardHint',
              '↑↓ Select · Enter Confirm · Esc Close'
            )}
          </span>
        </div>
      ) : null}

      {switchError ? (
        <div
          role="alert"
          className="border-t border-destructive/20 bg-destructive/10 px-3.5 py-1.5 text-[11px] text-destructive"
        >
          {switchError}
        </div>
      ) : null}

      <div className="flex items-center justify-between gap-2 border-t border-border/60 bg-muted/25 px-3.5 py-2.5">
        <label
          htmlFor={autoRetryId}
          className="flex cursor-pointer items-center gap-2 text-xs text-foreground select-none"
        >
          <Checkbox
            id={autoRetryId}
            checked={autoRetry}
            onCheckedChange={(checked) => setAutoRetry(checked === true)}
          />
          <span>
            {t(
              'components.native-chat.quotaSwitch.autoRetryLabel',
              'Auto-retry last message after switching'
            )}
          </span>
        </label>
        <Button
          type="button"
          size="sm"
          disabled={!effectiveSelectedId || submitting}
          onClick={() => void handleConfirm()}
          className="h-7 shrink-0 px-3 text-xs"
        >
          {t('components.native-chat.quotaSwitch.switchAndContinue', 'Switch & continue')}
        </Button>
      </div>
    </div>
  )
}
