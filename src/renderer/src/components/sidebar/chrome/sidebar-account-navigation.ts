import { useAppStore } from '@/store/index'

/** Settings home already surfaces the Tavro account card and the consolidated quick entries. */
export function openSettingsFromAccountMenu(): void {
  const store = useAppStore.getState()
  store.openSettingsPage()
  store.openSettingsTarget({ pane: 'general', repoId: null })
}

/** Opens Settings on the Tavro account pane for sign-in and account management. */
export function openTavroAccountSettings(): void {
  const store = useAppStore.getState()
  store.openSettingsPage()
  store.openSettingsTarget({ pane: 'tavro-account', repoId: null })
}

/** Opens Settings on AI provider accounts so any provider account can be added. */
export function openProviderAccountsSettings(): void {
  const store = useAppStore.getState()
  store.openSettingsPage()
  store.openSettingsTarget({ pane: 'accounts', repoId: null })
}
