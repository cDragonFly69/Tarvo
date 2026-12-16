import { Languages, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { toast } from 'sonner'
import {
  cancelNativeChatDraftTranslation,
  useNativeChatTranslationPending
} from './native-chat-outgoing-translation'
import {
  nativeChatTranslationError,
  observeNativeChatTranslationState,
  useNativeChatTranslationState
} from './native-chat-translation-state'

export function NativeChatTranslationToggle({
  sessionId,
  scope
}: {
  sessionId: string
  scope: string
}) {
  const t = useTranslate()
  const state = useNativeChatTranslationState()
  const working = useNativeChatTranslationPending(sessionId)
  const api = window.api?.nativeChatTranslation
  if (!state || !api) {
    return null
  }
  const active = state.outgoing || working
  const pair = t('chatTranslation.outgoingPair', 'ZH → EN')
  const label = working
    ? t('chatTranslation.cancelTranslation', 'Cancel translation')
    : state.outgoing
      ? t('chatTranslation.enabled', 'Translation on')
      : t('chatTranslation.disabled', 'Translation off')
  const tooltip = state.outgoing && !working ? `${label} · ${pair}` : label
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="composer-translation"
          size="icon-composer"
          data-active={active ? 'true' : undefined}
          data-translating={working ? 'true' : undefined}
          aria-label={label}
          aria-pressed={working ? undefined : state.outgoing}
          onClick={() => {
            if (working) {
              cancelNativeChatDraftTranslation(sessionId, scope)
              return
            }
            void api
              .setFlag('outgoing', !state.outgoing)
              .then(observeNativeChatTranslationState, (error: unknown) =>
                toast.error(nativeChatTranslationError(error))
              )
          }}
        >
          {working ? (
            <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
          ) : (
            <Languages className="size-4" strokeWidth={active ? 1.95 : 1.65} aria-hidden />
          )}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={4}>
        {tooltip}
      </TooltipContent>
    </Tooltip>
  )
}
