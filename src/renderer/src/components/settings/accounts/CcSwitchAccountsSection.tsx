import { RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useCcSwitchProviders } from '@/hooks/use-cc-switch-providers'
import { useTranslate } from '@/i18n/use-translate'
import type { CcSwitchApp } from '../../../../../shared/cc-switch/cc-switch-types'
import {
  antigravityGatewayAccountId,
  subscriptionAccountId
} from '../../../../../shared/cc-switch/cc-switch-subscriptions'
import { isProviderAccountAuth } from '../../native-chat/session/options/controls/provider-auth-mode'
import { SettingsGroup } from '../section-layout/SettingsGroup'

export function CcSwitchAccountsSection({ app }: { app: CcSwitchApp }): React.JSX.Element {
  const t = useTranslate()
  const { providers, error, loading, refresh } = useCcSwitchProviders(app)
  const sources = providers.filter(
    (provider) =>
      !provider.subscription &&
      subscriptionAccountId(provider.id) === undefined &&
      antigravityGatewayAccountId(provider.id) === undefined
  )
  return (
    <SettingsGroup
      title={t('ccSwitchAccounts.title', 'CC Switch')}
      description={t(
        'ccSwitchAccounts.description',
        'Use these sources in the chat model menu. Configuration is read from CC Switch without changing its active provider.'
      )}
    >
      <div className="flex items-center justify-between py-2">
        <span className="text-sm">
          {t('ccSwitchAccounts.count', '{{count}} configured sources', { count: sources.length })}
        </span>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={t('ccSwitchAccounts.refresh', 'Refresh CC Switch sources')}
          onClick={refresh}
          disabled={loading}
        >
          <RefreshCw className={loading ? 'animate-spin' : undefined} />
        </Button>
      </div>
      {error ? (
        <p role="alert" className="py-2 text-xs text-destructive">
          {error}
        </p>
      ) : null}
      {sources.map((provider) => (
        <div key={provider.id} className="flex min-h-11 items-center justify-between gap-3 py-2">
          <div className="min-w-0">
            <div className="break-words text-sm">{provider.name}</div>
            <p className="text-xs text-muted-foreground">
              {provider.unavailableReason ??
                (isProviderAccountAuth(provider)
                  ? t('ccSwitchAccounts.official', 'Official login · uses the selected CLI account')
                  : t('ccSwitchAccounts.api', 'API configuration · {{count}} model entries', {
                      count: provider.models.length
                    }))}
            </p>
          </div>
          {provider.current ? (
            <span className="shrink-0 text-xs text-muted-foreground">
              {t('ccSwitchAccounts.current', 'Active in CC Switch')}
            </span>
          ) : null}
        </div>
      ))}
    </SettingsGroup>
  )
}
