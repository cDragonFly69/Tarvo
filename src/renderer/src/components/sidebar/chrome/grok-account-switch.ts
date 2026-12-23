import { toast } from 'sonner'
import type { Translate } from '@/i18n/use-translate'

/** Switches the active Grok account (null = System default), reporting the outcome. */
export function switchGrokAccount(args: {
  accountId: string
  fetchSettings: () => Promise<void> | void
  handleRefresh: () => void
  setSwitching: (switching: boolean) => void
  t: Translate
}): void {
  const { accountId, fetchSettings, handleRefresh, setSwitching, t } = args
  const grokAccountId = accountId === 'grok:system-default' ? null : accountId
  setSwitching(true)
  void window.api.grokAccounts
    .select({ accountId: grokAccountId })
    .then(async () => {
      await fetchSettings()
      handleRefresh()
      toast.success(
        t('statusBar.usage.quickSwitchDone', 'Switched to an account with available quota.')
      )
    })
    .catch((cause: unknown) =>
      toast.error(
        cause instanceof Error
          ? cause.message
          : t('statusBar.usage.quickSwitchFailed', 'Failed to switch account.')
      )
    )
    .finally(() => setSwitching(false))
}
