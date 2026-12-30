import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import {
  contextUsageRingReadout,
  type NativeChatContextUsageSummary
} from '../../../../../shared/native-chat/native-chat-context-usage-summary'
import type {
  SessionInspectorQuery,
  SessionInspectorReport
} from '../../../../../shared/session-inspector/session-inspector-types'
import { ContextBreakdownCard } from './ContextBreakdownCard'
import { openRequestInspector } from './session-inspector-store'
import { useSessionInspector } from './use-session-inspector'

const RING_SIZE = 16
const RING_STROKE = 2
const RING_RADIUS = (RING_SIZE - RING_STROKE) / 2
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS
const METRIC_RING_SIZE = 13
const METRIC_RING_STROKE = 1.7
const METRIC_RING_RADIUS = (METRIC_RING_SIZE - METRIC_RING_STROKE) / 2
const METRIC_RING_CIRCUMFERENCE = 2 * Math.PI * METRIC_RING_RADIUS
/** Long enough that a pointer crossing the ring toward dictation doesn't flash the card. */
const HOVER_OPEN_DELAY_MS = 150
/** Long enough for the pointer to cross the gap between the ring and the card. */
const HOVER_CLOSE_DELAY_MS = 100

/** Card open state where only mouse hover waits, to open and to close; any explicit change drops a pending hover. */
function useContextCardOpen(): {
  open: boolean
  setOpen: (next: boolean) => void
  setOpenAfterHover: (next: boolean) => void
} {
  const [open, setOpenState] = useState(false)
  const cancelPendingHover = useRef<(() => void) | null>(null)
  const dropPendingHover = useCallback((): void => {
    cancelPendingHover.current?.()
    cancelPendingHover.current = null
  }, [])
  useEffect(() => dropPendingHover, [dropPendingHover])
  const setOpen = useCallback(
    (next: boolean): void => {
      dropPendingHover()
      setOpenState(next)
    },
    [dropPendingHover]
  )
  const setOpenAfterHover = useCallback(
    (next: boolean): void => {
      dropPendingHover()
      // The card isn't mounted yet, so its own Escape handling can't cancel a pending open.
      const onKeyDown = (event: KeyboardEvent): void => {
        if (event.key === 'Escape') {
          dropPendingHover()
        }
      }
      const timer = setTimeout(
        () => setOpen(next),
        next ? HOVER_OPEN_DELAY_MS : HOVER_CLOSE_DELAY_MS
      )
      document.addEventListener('keydown', onKeyDown, true)
      cancelPendingHover.current = () => {
        clearTimeout(timer)
        document.removeEventListener('keydown', onKeyDown, true)
      }
    },
    [dropPendingHover, setOpen]
  )
  return { open, setOpen, setOpenAfterHover }
}

/** Composer ring for context-window usage; hover, click, tap, or Enter shows the context breakdown. */
export function NativeChatContextUsageRing({
  usage,
  compact = false,
  report,
  query
}: {
  usage: NativeChatContextUsageSummary
  /** Fits the composer's micro-metrics row: a 13px ring with its percentage beside it. */
  compact?: boolean
  report?: SessionInspectorReport
  query?: SessionInspectorQuery
}): React.JSX.Element {
  const t = useTranslate()
  const { filled, critical, used, window } = contextUsageRingReadout(usage)
  const ringSize = compact ? METRIC_RING_SIZE : RING_SIZE
  const ringStroke = compact ? METRIC_RING_STROKE : RING_STROKE
  const ringRadius = compact ? METRIC_RING_RADIUS : RING_RADIUS
  const ringCircumference = compact ? METRIC_RING_CIRCUMFERENCE : RING_CIRCUMFERENCE
  const percent = `${usage.estimated ? '≈' : ''}${usage.percentage}`
  const label = t(
    'components.native-chat.contextUsage.label',
    'Context {{used}} of {{window}} tokens, {{percent}}% used',
    { used, window, percent }
  )
  const ownerId = useId()
  const { open, setOpen, setOpenAfterHover } = useContextCardOpen()
  const { inspector, failed } = useSessionInspector(open, report, query, ownerId)
  return (
    <div
      className="flex shrink-0"
      // Only mouse hover drives delays; touch leaves before click, and portal entry must cancel pending close.
      onPointerEnter={(event) => {
        if (event.pointerType === 'mouse') {
          setOpenAfterHover(true)
        }
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === 'mouse') {
          setOpenAfterHover(false)
        }
      }}
      onContextMenu={() => setOpen(false)}
    >
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={label}
            aria-expanded={open}
            data-native-chat-context-usage={usage.percentage}
            data-native-chat-context-usage-estimated={usage.estimated ? 'true' : undefined}
            data-native-chat-context-usage-compact={compact ? '' : undefined}
            className={cn(
              compact
                ? 'inline-flex h-6 shrink-0 items-center gap-1 rounded-md px-1.5 text-xs tabular-nums leading-none text-chat-foreground-faint outline-none hover:bg-accent hover:text-chat-foreground focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:h-11'
                : 'icon-control flex size-5.5 items-center justify-center rounded-md text-chat-foreground-faint outline-none hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:size-11',
              critical && 'text-destructive'
            )}
            // A read-only readout: clicking it must not pull focus out of the composer.
            onMouseDown={(event) => event.preventDefault()}
            onClick={(event) => {
              // Open, never toggle: a hover already opened it, and a click must not close it.
              event.preventDefault()
              setOpen(true)
            }}
          >
            <svg
              width={ringSize}
              height={ringSize}
              viewBox={`0 0 ${ringSize} ${ringSize}`}
              aria-hidden="true"
              className="-rotate-90 shrink-0"
            >
              <circle
                cx={ringSize / 2}
                cy={ringSize / 2}
                r={ringRadius}
                fill="none"
                stroke="currentColor"
                strokeWidth={ringStroke}
                className="opacity-25"
              />
              <circle
                cx={ringSize / 2}
                cy={ringSize / 2}
                r={ringRadius}
                fill="none"
                stroke="currentColor"
                strokeWidth={ringStroke}
                strokeLinecap="round"
                strokeDasharray={ringCircumference}
                strokeDashoffset={ringCircumference * (1 - filled / 100)}
              />
            </svg>
            {compact ? (
              <>
                <span className="hidden whitespace-nowrap @sm:inline">
                  {t('components.native-chat.contextUsage.metricLabel', 'Context {{percent}}%', {
                    percent
                  })}
                </span>
                <span className="whitespace-nowrap @sm:hidden">{percent}%</span>
              </>
            ) : null}
          </button>
        </PopoverTrigger>
        <PopoverContent
          aria-label={label}
          side="top"
          align={compact ? 'end' : 'center'}
          collisionPadding={12}
          sideOffset={8}
          tone="readout"
          className="w-auto"
          onOpenAutoFocus={(event) => event.preventDefault()}
          // Closing on pointer leave or Escape would otherwise focus the ring and strand typing.
          onCloseAutoFocus={(event) => event.preventDefault()}
          onEscapeKeyDown={() => setOpen(false)}
        >
          <ContextBreakdownCard
            usage={usage}
            report={inspector}
            failed={failed}
            model={query?.modelLabel}
            onClose={() => setOpen(false)}
            onOpenRequests={() => {
              setOpen(false)
              openRequestInspector(ownerId, inspector)
            }}
          />
        </PopoverContent>
      </Popover>
    </div>
  )
}
