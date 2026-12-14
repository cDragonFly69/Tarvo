import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { useNativeChatUsageLimitActions } from '../../usage/NativeChatUsageLimitActions'

export function NativeChatCodexProviderChoice({
  failureKind
}: {
  failureKind?: string
}): React.JSX.Element | null {
  const t = useTranslate()
  const actions = useNativeChatUsageLimitActions()
  const switchModel = actions?.switchModel
  return failureKind === 'codexOfficialClientRequired' && switchModel ? (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={actions.disabled}
      onClick={() => switchModel('providers')}
    >
      {t('modelRoute.selectProvider', 'Select Provider')}
    </Button>
  ) : null
}
