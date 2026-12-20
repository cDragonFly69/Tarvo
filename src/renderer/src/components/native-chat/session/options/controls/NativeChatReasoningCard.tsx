import { useTranslate } from '@/i18n/use-translate'
import { EffortSlider } from '@/components/ui/effort-slider'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/class-names'
import type {
  SessionOptionDescriptor,
  SessionOptionValue
} from '../../../../../../../shared/native-chat/input/native-chat-session-options'
import {
  orderEffortLevels,
  resolveEffortChoice
} from '../../../../../../../shared/agent-session/options/view/effort-level-order'
import {
  nativeChatSessionChoiceLabel,
  nativeChatSessionChoiceShortLabel,
  nativeChatSessionOptionDisabledReason
} from '../../../../../../../shared/native-chat/input/session-options/native-chat-session-option-labels'
import { sayNativeChatSessionOptionTranslated as say } from './native-chat-session-option-labels-text'
import { NativeChatSessionOptionRows } from './NativeChatSessionOptionRows'
import { NativeChatSessionSpeedButton } from './NativeChatSessionSpeedButton'
import { nativeChatFastModeState } from '../../../../../../../shared/native-chat/input/session-options/native-chat-session-speed-tiers'
import { buildBrowsedEffortDescriptor } from './use-native-chat-model-effort'

export function NativeChatReasoningCard(props: {
  effort?: SessionOptionDescriptor
  leading?: React.ReactNode
  speedControl?: React.ReactNode
  fastActive?: boolean
  options: readonly SessionOptionDescriptor[]
  pendingIds: ReadonlySet<string>
  compact?: boolean
  disabled?: boolean
  disabledReason?: string | null
  error?: string | null
  availabilityMessage?: string | null
  onRefreshCatalog?: () => void
  onSet: (descriptor: SessionOptionDescriptor, value: SessionOptionValue) => void
  onAction: (descriptor: SessionOptionDescriptor) => void
}): React.JSX.Element {
  const t = useTranslate()
  const { effort } = props
  const available = effort?.kind.type === 'select' ? effort.kind.choices : []
  const choices = orderEffortLevels(
    available.filter((choice) => choice.value !== 'default' && choice.value.trim().length > 0)
  )
  const requestedCurrent = effort?.kind.type === 'select' ? effort.kind.currentValue : undefined
  const current = resolveEffortChoice(choices, { requested: requestedCurrent })?.choice.value
  const disabled =
    props.disabled || !effort?.settable || props.pendingIds.has('effort') || choices.length < 2
  const disabledReason =
    props.disabledReason ??
    nativeChatSessionOptionDisabledReason(effort?.disabledReason, say) ??
    (choices.length < 2
      ? t('modelRoute.noEffort', 'This provider has no adjustable reasoning level')
      : undefined)
  const hasAdjustableEffort = choices.length >= 2
  const availabilityMessage = props.availabilityMessage ?? disabledReason
  const levels = choices.map((choice) => ({
    value: choice.value,
    label:
      nativeChatSessionChoiceLabel(choice, say, 'effort').trim() ||
      choice.label.trim() ||
      choice.value,
    shortLabel:
      choices.length > 5 ? nativeChatSessionChoiceShortLabel(choice, say, 'effort') : undefined
  }))
  const onValueChange = (value: string) => {
    if (effort) {
      props.onSet(effort, value)
    }
  }
  const label = t('components.native-chat.composer.thinking', 'Thinking')
  const slider = (
    <EffortSlider
      key={JSON.stringify(choices.map((choice) => choice.value))}
      levels={levels}
      value={current}
      disabled={disabled}
      disabledReason={disabledReason}
      label={label}
      headingStart={props.speedControl}
      fastActive={props.fastActive}
      copy={{
        faster: t('modelRoute.effortFaster', 'Faster'),
        smarter: t('modelRoute.effortSmarter', 'Smarter'),
        help: t('modelRoute.effortHelp', 'About thinking levels'),
        note: t('modelRoute.effortHelpNote', 'Higher thinking levels can take longer.')
      }}
      layout={props.compact ? 'embedded' : 'card'}
      onValueChange={onValueChange}
    />
  )
  return (
    <div className="w-full min-w-0">
      <div className="space-y-2">
        <div className={props.leading ? 'flex min-w-0 items-stretch gap-3.5' : undefined}>
          {props.leading}
          {props.leading ? <div aria-hidden className="w-px shrink-0 bg-border/70" /> : null}
          <div
            data-option-id="effort"
            className={cn(
              props.leading && 'min-w-0 flex-1',
              props.compact && 'flex justify-center'
            )}
          >
            {!hasAdjustableEffort ? (
              <div
                className={cn(
                  'flex min-w-0 items-center justify-between gap-2 px-3 py-2',
                  props.compact && 'min-h-12'
                )}
              >
                {props.speedControl}
                <p
                  role={props.availabilityMessage ? 'status' : 'note'}
                  className="min-w-0 text-xs text-muted-foreground"
                >
                  {availabilityMessage ??
                    t('modelRoute.noEffort', 'This provider has no adjustable reasoning level')}
                </p>
                {props.onRefreshCatalog ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="shrink-0"
                    onClick={props.onRefreshCatalog}
                  >
                    {t('modelRoute.retryProviderModels', 'Retry model catalog')}
                  </Button>
                ) : null}
              </div>
            ) : (
              slider
            )}
          </div>
        </div>
        {props.error ? (
          <p role="alert" className="text-xs text-destructive">
            {props.error}
          </p>
        ) : null}
        {props.compact && props.onRefreshCatalog && hasAdjustableEffort ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="ml-auto"
            onClick={props.onRefreshCatalog}
          >
            {t('modelRoute.retryProviderModels', 'Retry model catalog')}
          </Button>
        ) : null}
      </div>
      <NativeChatSessionOptionRows
        options={props.options}
        shownReason={null}
        pendingIds={props.pendingIds}
        onSet={props.onSet}
        onAction={props.onAction}
      />
    </div>
  )
}

export function NativeChatModelPopoverFooter(props: {
  leading?: React.ReactNode
  editingCurrentSource: boolean
  effort?: SessionOptionDescriptor
  speed?: SessionOptionDescriptor
  pendingEffort: string
  browsedEfforts?: readonly string[]
  modelList: boolean
  shownOptions: readonly SessionOptionDescriptor[]
  pendingIds: ReadonlySet<string>
  busy: boolean
  modelId: string
  providerUnavailable: boolean
  disabledReason: string | null
  error: string | null
  availabilityMessage: string | null
  onRefreshCatalog?: () => void
  onPendingEffort: (value: string) => void
  onSet: (descriptor: SessionOptionDescriptor, value: SessionOptionValue) => void
  onAction: (descriptor: SessionOptionDescriptor) => void
}): React.JSX.Element {
  const t = useTranslate()
  const browsedEffort = buildBrowsedEffortDescriptor({
    editingCurrentSource: props.editingCurrentSource,
    effort: props.effort,
    pendingEffort: props.pendingEffort,
    browsedEfforts: props.browsedEfforts,
    label: t('components.native-chat.composer.thinking', 'Thinking')
  })
  const speedControl =
    props.editingCurrentSource && props.speed ? (
      <NativeChatOptionSpeedFooter
        speed={props.speed}
        disabled={
          props.busy || props.pendingIds.has(props.modelId) || props.pendingIds.has(props.speed.id)
        }
        onSet={props.onSet}
        onAction={props.onAction}
      />
    ) : undefined
  const fastActive = props.editingCurrentSource && nativeChatFastModeState(props.speed) === true
  return (
    <NativeChatReasoningCard
      leading={props.leading}
      speedControl={speedControl}
      fastActive={fastActive}
      effort={browsedEffort}
      compact={props.modelList}
      options={
        props.editingCurrentSource
          ? props.shownOptions.filter(
              (option) => option !== props.effort && (!props.modelList || option !== props.speed)
            )
          : []
      }
      pendingIds={props.pendingIds}
      disabled={
        props.editingCurrentSource
          ? props.busy || props.pendingIds.has(props.modelId) || props.providerUnavailable
          : props.busy
      }
      disabledReason={props.disabledReason}
      error={props.editingCurrentSource ? props.error : null}
      availabilityMessage={props.editingCurrentSource ? props.availabilityMessage : null}
      onRefreshCatalog={props.editingCurrentSource ? props.onRefreshCatalog : undefined}
      onSet={(descriptor, value) =>
        !props.editingCurrentSource && descriptor.id === 'effort' && typeof value === 'string'
          ? props.onPendingEffort(value)
          : props.onSet(descriptor, value)
      }
      onAction={props.onAction}
    />
  )
}

export function NativeChatOptionSpeedFooter(props: {
  speed?: SessionOptionDescriptor
  disabled: boolean
  onSet: (descriptor: SessionOptionDescriptor, value: SessionOptionValue) => void
  onAction: (descriptor: SessionOptionDescriptor) => void
}): React.JSX.Element | null {
  if (!props.speed) {
    return null
  }
  const speed = props.speed
  return (
    <div data-option-id={speed.id} className="flex shrink-0">
      <NativeChatSessionSpeedButton
        descriptor={speed}
        presentation="footer"
        disabled={props.disabled}
        onSet={(value) => props.onSet(speed, value)}
        onAction={speed.action ? () => props.onAction(speed) : undefined}
      />
    </div>
  )
}
