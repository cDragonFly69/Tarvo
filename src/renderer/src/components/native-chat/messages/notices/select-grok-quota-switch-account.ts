import type { AccountOwner } from '@/runtime/provider-accounts/ownership/wsl-host-account-owner'
import { useAppStore } from '@/store/index'

/** Switches the active Grok account from the quota-switch popover (host-local only). */
export async function selectGrokQuotaSwitchAccount(args: {
  accountId: string | null
  target: AccountOwner['target']
  fetchSettings: () => Promise<void> | void
}): Promise<void> {
  if (args.target.kind !== 'local') {
    return
  }
  await window.api.grokAccounts.select({ accountId: args.accountId })
  await args.fetchSettings()
  await useAppStore.getState().refreshGrokRateLimits()
}
