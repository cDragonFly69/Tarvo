import React, { useState } from 'react'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { ProviderQuotaAccountEntry } from '@/components/status-bar/usage/provider-quota-ring-accounts'
import { SidebarAccountMenuContent } from './SidebarAccountMenuContent'
import { SidebarAccountSwitchView } from './SidebarAccountSwitchView'
import { splitAccountDisplay } from './SidebarAccountPopoverParts'

export {
  AccountAvatar,
  resolveAccountListMaxHeight,
  splitAccountDisplay
} from './SidebarAccountPopoverParts'

export function SidebarAccountPopoverCard({
  providers,
  activeProvider,
  providerAccounts,
  currentAccount,
  now,
  isRefreshing,
  isSwitching,
  onSelectProvider,
  onRefresh,
  onSwitchAccount,
  onAddAccount,
  onOpenSettings,
  onOpenEnvironment,
  onOpenAbout,
  onOpenUpdates
}: {
  providers: readonly ProviderRateLimits[]
  activeProvider: ProviderRateLimits['provider']
  providerAccounts: readonly ProviderQuotaAccountEntry[]
  currentAccount: ProviderQuotaAccountEntry
  now: number
  isRefreshing: boolean
  isSwitching: boolean
  onSelectProvider: (provider: ProviderRateLimits['provider']) => void
  onRefresh: () => void
  onSwitchAccount: (provider: ProviderRateLimits['provider'], accountId: string) => void
  onAddAccount: (provider: ProviderRateLimits['provider']) => void
  onOpenSettings?: () => void
  onOpenEnvironment?: () => void
  onOpenAbout?: () => void
  onOpenUpdates?: () => void
}): React.JSX.Element {
  const [view, setView] = useState<'menu' | 'accounts'>('menu')
  const fullLabel = currentAccount.label
  const { primary, email } = splitAccountDisplay(fullLabel)

  if (view === 'accounts') {
    return (
      <SidebarAccountSwitchView
        providers={providers}
        activeProvider={activeProvider}
        providerAccounts={providerAccounts}
        now={now}
        isRefreshing={isRefreshing}
        isSwitching={isSwitching}
        onBack={() => setView('menu')}
        onSelectProvider={onSelectProvider}
        onRefresh={onRefresh}
        onSwitchAccount={onSwitchAccount}
        onAddAccount={onAddAccount}
      />
    )
  }

  return (
    <SidebarAccountMenuContent
      currentAccount={currentAccount}
      primaryName={primary}
      email={email}
      now={now}
      onOpenAccounts={() => setView('accounts')}
      onOpenSettings={() => onOpenSettings?.()}
      onOpenEnvironment={() => onOpenEnvironment?.()}
      onOpenAbout={() => onOpenAbout?.()}
      onOpenUpdates={() => onOpenUpdates?.()}
    />
  )
}
