import type { ComponentProps } from 'react'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { cn } from '@/lib/class-names'
import { useDeferredPending } from '../../mcp/use-deferred-pending'

export type ComposerPrimaryActionState =
  | 'send'
  | 'stop'
  | 'stopping'
  | 'resume'
  | 'resuming'
  | 'steer'

/** The composer's round primary action. `compact` fits a one-line box, beside its + button. */
export function NativeChatComposerPrimaryButton({
  variant,
  actionState = 'send',
  size = 'default',
  focusComposer,
  children,
  ...props
}: Omit<ComponentProps<typeof Button>, 'size' | 'className' | 'onMouseDown'> & {
  actionState?: ComposerPrimaryActionState
  size?: 'default' | 'compact'
  focusComposer?: () => void
}): React.JSX.Element {
  const resolvedVariant =
    variant ??
    (actionState === 'stop' || actionState === 'stopping' ? 'composer-stop' : 'composer-send')
  const pending = actionState === 'stopping' || actionState === 'resuming'
  const showPending = useDeferredPending(pending) && pending

  return (
    <Button
      type="button"
      variant={resolvedVariant}
      size={size === 'compact' ? 'icon-round-compact' : 'icon-round'}
      data-composer-action-state={actionState}
      {...props}
      onMouseDown={(event) => {
        // A press keeps focus where it was; a focused button drops it to <body> when it disables.
        event.preventDefault()
        // Except in another split's chat editor, where Cmd/Ctrl+Enter would still send that chat's draft.
        const button = event.currentTarget
        const focusedChat = button.ownerDocument.activeElement
          ?.closest('[data-native-chat-prompt-editor]')
          ?.closest('[data-native-chat-root]')
        if (event.button === 0 && focusedChat && !focusedChat.contains(button)) {
          focusComposer?.()
        }
      }}
    >
      <span className="grid size-4 place-items-center" aria-hidden="true">
        <span
          className={cn(
            'col-start-1 row-start-1 inline-flex transition-opacity duration-150 motion-reduce:transition-none',
            showPending && 'opacity-0'
          )}
        >
          {children}
        </span>
        {showPending && (
          <span className="col-start-1 row-start-1 inline-flex animate-in fade-in duration-150 motion-reduce:animate-none">
            <LoadingSpinner className="size-4" />
          </span>
        )}
      </span>
    </Button>
  )
}
