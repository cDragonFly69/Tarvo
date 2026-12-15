import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
  XIcon
} from 'lucide-react'
import { useRef, type SyntheticEvent } from 'react'
import { Toaster as Sonner, type ToasterProps } from 'sonner'
import { useAppStore } from '@/store/index'
import { MODAL_OVERLAY_CHILD_SELECTOR } from '@/lib/overlay-interaction/body-overlay-attributes'
import {
  NOTIFICATION_CARD_STACK_BOTTOM,
  NOTIFICATION_CARD_STACK_HEIGHT_VAR
} from '@/lib/notifications/notification-card-stack-height'
import { useNotificationCardLayoutVarReader } from '@/lib/notifications/notification-card-layout-vars'
import { useToasterModalLayer } from './toaster-modal-layer'

// Why: a short outcome reads best with its action beside it; the toaster's default wraps actions below.
export const INLINE_ACTION_CLASS_NAMES = {
  toast: '!items-center',
  closeButton: '!top-1/2 !-translate-y-1/2',
  icon: '!mt-0',
  content: '!basis-0',
  actionButton: '!m-0'
}

// Why: a two-way choice ends at the right edge, the way the Windows terminal weight notice keeps Okay
// at the end; the global footer rule otherwise starts actions under the copy.
export const TRAILING_ACTIONS_CLASS_NAMES = {
  cancelButton: '!ml-auto'
}

// Why: scope to real modals; Radix menus/selects also set body pointer-events:none.
function isModalOverlayOpen(element: Element): boolean {
  return element.ownerDocument.body.querySelector(MODAL_OVERLAY_CHILD_SELECTOR) !== null
}

function blockModalToastInteraction(event: SyntheticEvent): void {
  const target = event.target
  if (
    target instanceof Element &&
    target.closest('[data-sonner-toast]') !== null &&
    target.closest('[data-close-button]') === null &&
    isModalOverlayOpen(target)
  ) {
    event.preventDefault()
    event.stopPropagation()
  }
}

const TOASTER_OFFSET = {
  // The empty stack's 40px baseline needs clearance above the 45px bar (48px on touch).
  bottom: `calc(${NOTIFICATION_CARD_STACK_BOTTOM} + env(safe-area-inset-bottom, 0px) + var(${NOTIFICATION_CARD_STACK_HEIGHT_VAR}, 0.75rem))`,
  // Why 1rem: the cards' right edge, so a toast above them lines up instead of jutting left.
  right: '1rem'
}

const TOASTER_STYLE: React.CSSProperties & Record<`--${string}`, string> = {
  '--normal-bg': 'var(--notice-surface)',
  '--normal-text': 'var(--popover-foreground)',
  '--normal-border': 'var(--notice-border)',
  '--width': 'min(22.5rem, calc(100vw - 2rem))'
}

const Toaster = ({ ...props }: ToasterProps) => {
  const theme = useAppStore((s) => s.settings?.theme) || 'system'
  const wrapperRef = useRef<HTMLDivElement>(null)
  useNotificationCardLayoutVarReader(wrapperRef)
  const { raised, trackActionOverModal } = useToasterModalLayer(wrapperRef)
  // Lowered behind a modal, toasts keep #32065's close-only gate; raised, their actions run.
  const gateModalToastInteraction = (event: SyntheticEvent): void => {
    if (raised) {
      trackActionOverModal(event)
    } else {
      blockModalToastInteraction(event)
    }
  }

  return (
    <div
      ref={wrapperRef}
      data-toasts-raised={raised ? '' : undefined}
      onPointerDownCapture={(event) => {
        if (
          event.target instanceof Element &&
          event.target.closest('[data-close-button]') &&
          isModalOverlayOpen(event.target)
        ) {
          // Toast interactions must not reach the backdrop or move modal focus.
          event.preventDefault()
          event.stopPropagation()
        } else {
          blockModalToastInteraction(event)
        }
      }}
      onClickCapture={gateModalToastInteraction}
      onAuxClickCapture={raised ? undefined : blockModalToastInteraction}
      onContextMenuCapture={raised ? undefined : blockModalToastInteraction}
    >
      <Sonner
        theme={theme as ToasterProps['theme']}
        position="bottom-right"
        // Clear the status bar, then any notification cards in this corner, at both breakpoints.
        offset={TOASTER_OFFSET}
        mobileOffset={TOASTER_OFFSET}
        className="toaster group"
        icons={{
          close: <XIcon className="size-4" />,
          success: <CircleCheckIcon className="size-4 text-status-success" />,
          info: <InfoIcon className="size-4 text-callout-note" />,
          warning: <TriangleAlertIcon className="size-4 text-status-warning-text" />,
          error: <OctagonXIcon className="size-4 text-destructive" />,
          loading: <Loader2Icon className="size-4 animate-spin" />
        }}
        style={TOASTER_STYLE}
        {...props}
      />
    </div>
  )
}

export { Toaster }
