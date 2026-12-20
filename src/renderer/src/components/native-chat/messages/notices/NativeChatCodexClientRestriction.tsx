import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { useNativeChatUsageLimitActions } from '../../usage/NativeChatUsageLimitActions'

export function NativeChatCodexClientRestriction(): React.JSX.Element {
  const t = useTranslate()
  const chooseProvider = useNativeChatUsageLimitActions()?.chooseProvider
  return (
    <div className="space-y-2 text-sm text-chat-foreground">
      <p>
        {t(
          'components.native-chat.notices.codexClientRestricted',
          'This account only accepts official Codex clients (403). Choose a provider that supports Tavro or use the official Codex CLI.'
        )}
      </p>
      {chooseProvider ? (
        <Button size="sm" variant="outline" onClick={chooseProvider}>
          {t('modelRoute.chooseProvider', 'Choose an API provider')}
        </Button>
      ) : null}
    </div>
  )
}
