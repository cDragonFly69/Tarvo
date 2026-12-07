import { useTranslate } from '@/i18n/use-translate'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { cn } from '@/lib/class-names'
import { NativeChatInterruptedContinueButton } from './NativeChatInterruptedContinue'
import type { NativeChatUsageLimitAutoContinueState } from './native-chat-usage-limit-auto-continue-setting'

export function NativeChatUsageRecoveryChoice({
  auto,
  tone = 'default',
  onContinue,
  disabled
}: {
  auto: NativeChatUsageLimitAutoContinueState
  tone?: 'default' | 'warning'
  onContinue: (hadFocus?: boolean) => void
  disabled?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const automatic = auto.kind === 'scheduled' || auto.kind === 'waiting'
  return (
    <div
      className={cn(
        'space-y-2 border-t bg-background/40 px-3.5 py-2.5',
        tone === 'warning' ? 'border-status-warning-border/60' : 'border-border/60'
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <ToggleGroup
          type="single"
          variant="segmented-card"
          size="xs"
          spacing={1}
          className="grid-cols-1 @min-[280px]:grid-cols-2 @min-[420px]:w-auto"
          value={automatic ? 'automatic' : 'manual'}
          disabled={auto.changeDisabled}
          aria-label={t('components.native-chat.usageRecovery.behavior', 'When usage recovers')}
          onValueChange={(value) => {
            if (value) {
              auto.setEnabled?.(value === 'automatic')
            }
          }}
        >
          <ToggleGroupItem
            value="automatic"
            className="h-auto min-h-7 whitespace-normal px-2.5 text-xs font-medium"
            disabled={auto.kind === 'failed'}
          >
            {t('components.native-chat.usageRecovery.automatic', 'Auto-continue on recovery')}
          </ToggleGroupItem>
          <ToggleGroupItem
            value="manual"
            className="h-auto min-h-7 whitespace-normal px-2.5 text-xs font-medium"
          >
            {t('components.native-chat.usageRecovery.manual', 'Continue manually')}
          </ToggleGroupItem>
        </ToggleGroup>
        <div className="ml-auto flex items-center justify-end">
          <NativeChatInterruptedContinueButton
            onContinue={onContinue}
            disabled={disabled || auto.changeDisabled}
            explanation={t(
              'components.native-chat.usageRecovery.continueExplanation',
              'Check usage and continue where the task stopped.'
            )}
          />
        </div>
      </div>
      {auto.kind === 'failed' ? (
        <p className="text-xs leading-relaxed text-chat-warning">
          {t(
            'components.native-chat.usageRecovery.autoStopped',
            'Automatic continuation stopped. Check the last response before continuing manually.'
          )}
        </p>
      ) : null}
    </div>
  )
}
