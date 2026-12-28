import type { ComponentProps, ReactNode, Ref } from 'react'
import { Popover, PopoverContent } from '@/components/ui/popover'
import { cn } from '@/lib/class-names'
import {
  sessionOptionDispatchUnconfirmed,
  type SessionOptionDescriptor
} from '../../../../../../../shared/native-chat/input/native-chat-session-options'
import { nativeChatSessionOptionActionLabel } from '../../../../../../../shared/native-chat/input/session-options/native-chat-session-option-labels'
import { sayNativeChatSessionOptionTranslated as say } from './native-chat-session-option-labels-text'
import { structuredAgentLabel } from '@/lib/agent-session/launch/structured-agent-session-launch-label'
import { NativeChatModelIcon } from './NativeChatModelIcon'
import { agentModelBrand } from './native-chat-model-brand'
import { NativeChatSessionOptionActionContent } from './NativeChatSessionOptionActionContent'
import {
  NativeChatPickerTrigger,
  focusNativeChatPicker,
  preventModelSearchEscape
} from './NativeChatPickerTrigger'

export function NativeChatSessionOptionPopoverFrame(props: {
  open: boolean
  canOpen: boolean
  onOpenChange: (open: boolean) => void
  currentModel: string | undefined
  modelLabel: string
  agent: string | undefined
  trigger: ComponentProps<typeof NativeChatPickerTrigger>['model']
  modelName: string
  modelReason: string | null
  model: SessionOptionDescriptor
  shownOptions: readonly SessionOptionDescriptor[]
  triggerRef: Ref<HTMLButtonElement>
  onInteractOutside: (event: Event) => void
  onCloseAutoFocus: (event: Event) => void
  sourcesOpen: boolean
  requestedOptionId: string | null
  clearRequestedOption: () => void
  modelList: boolean
  modelPicker: ReactNode
  toolPicker?: ReactNode
  reasoningCard: ReactNode
  pendingModel: boolean
  onAction: () => void
}): React.JSX.Element {
  return (
    <Popover open={props.open} onOpenChange={(next) => props.onOpenChange(next && props.canOpen)}>
      <NativeChatPickerTrigger
        icon={
          <NativeChatModelIcon
            model={props.currentModel}
            label={props.modelLabel}
            fallbackBrand={agentModelBrand(props.agent)}
            size={18}
          />
        }
        label={
          !props.currentModel && props.agent ? structuredAgentLabel(props.agent) : props.modelLabel
        }
        model={props.trigger}
        tooltipLabel={props.modelName}
        accessibleName={props.modelName}
        disabled={!props.canOpen}
        disabledReason={props.modelReason}
        dispatched={
          sessionOptionDispatchUnconfirmed(props.model) ||
          props.shownOptions.some(sessionOptionDispatchUnconfirmed)
        }
        triggerRef={props.triggerRef}
        onOpen={() => props.onOpenChange(true)}
      />
      <PopoverContent
        tone="model-picker"
        align="center"
        side="bottom"
        sideOffset={10}
        collisionPadding={8}
        className={cn(
          'flex max-h-(--radix-popover-content-available-height) w-[min(32rem,calc(100vw-1.5rem))] max-w-(--radix-popover-content-available-width) flex-col overflow-hidden',
          props.modelList && 'h-[28rem]'
        )}
        onEscapeKeyDown={preventModelSearchEscape}
        onOpenAutoFocus={(event) => {
          void (props.sourcesOpen
            ? event.preventDefault()
            : focusNativeChatPicker(event, props.requestedOptionId))
          props.clearRequestedOption()
        }}
        onInteractOutside={(event) => {
          if (
            props.sourcesOpen ||
            (event.target instanceof Element && event.target.closest('[data-source-picker]'))
          ) {
            event.preventDefault()
            return
          }
          props.onInteractOutside(event)
        }}
        onCloseAutoFocus={props.onCloseAutoFocus}
      >
        {props.toolPicker}
        {props.modelList ? (
          props.modelPicker
        ) : (
          <NativeChatSessionOptionActionContent
            model={props.model}
            modelReason={props.modelReason}
            busy={props.pendingModel}
            actionLabel={nativeChatSessionOptionActionLabel(props.model, say)}
            onAction={props.onAction}
          >
            {props.reasoningCard}
          </NativeChatSessionOptionActionContent>
        )}
      </PopoverContent>
    </Popover>
  )
}
