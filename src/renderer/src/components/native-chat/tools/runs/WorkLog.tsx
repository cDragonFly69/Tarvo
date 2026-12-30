// Adapted from T3 Code 92101d64 (MIT), WorkLog and TimelineRowParts.
import { createContext, use, type ComponentProps, type ReactNode } from 'react'
import { cn } from '@/lib/class-names'

const GroupedRows = createContext(false)

export function useInWorkLogList(): boolean {
  return use(GroupedRows)
}

export function WorkLogList({
  children,
  indented = true
}: {
  children: ReactNode
  /** Under a summary line; a list with none above it starts at the text edge. */
  indented?: boolean
}) {
  return (
    <GroupedRows value>
      <div className={cn('flex min-w-0 flex-col', indented ? 'ps-4' : '-ms-1.5')}>{children}</div>
    </GroupedRows>
  )
}

type RowContent = {
  icon?: ReactNode
  label: ReactNode
  trailing?: ReactNode
  wrapLabel?: boolean
}

const focusRingClassName =
  'rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring'

type LineProps = Omit<ComponentProps<'div'>, 'className' | 'style' | 'children'>

function WorkLogLine({ icon, label, trailing, wrapLabel, ...lineProps }: RowContent & LineProps) {
  return (
    <div
      {...lineProps}
      className={cn(
        'flex min-h-6 min-w-0 gap-1.5 text-chat-summary select-none [&_*]:select-none',
        wrapLabel ? 'items-start' : 'items-center',
        lineProps.role === 'button' && focusRingClassName
      )}
    >
      <div
        className={cn('flex min-w-0 flex-1 gap-1.5', wrapLabel ? 'items-start' : 'items-center')}
      >
        {icon ? (
          <span className="flex size-6 shrink-0 items-center justify-center">{icon}</span>
        ) : null}
        <div
          className={cn(
            'min-w-0 flex-1 text-chat-foreground-faint',
            // A wrapped label with no spaces still has to break, or the lane clips it unmarked.
            wrapLabel ? 'wrap-anywhere' : 'truncate [&_*]:whitespace-nowrap'
          )}
        >
          {label}
        </div>
      </div>
      {trailing}
    </div>
  )
}

function useRowClassName(interactive: boolean, focusable = interactive) {
  const grouped = useInWorkLogList()
  return cn(
    'group/timeline-row relative w-full min-w-0 rounded-md px-0.5 text-left transition-colors',
    grouped ? 'py-0' : 'py-0.5',
    interactive && 'cursor-pointer',
    focusable && focusRingClassName
  )
}

export function WorkLogButton({
  icon,
  label,
  trailing,
  wrapLabel = false,
  ...buttonProps
}: RowContent & Omit<ComponentProps<'button'>, 'className' | 'style' | 'children'>) {
  const className = useRowClassName(true)
  return (
    <button {...buttonProps} type="button" className={cn(className, 'text-chat-summary')}>
      <WorkLogLine icon={icon} label={label} trailing={trailing} wrapLabel={wrapLabel} />
    </button>
  )
}

export function ActivityShimmerOverlay({
  children,
  className
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <span
      aria-hidden
      className="live-activity-focus pointer-events-none absolute inset-y-0 select-none"
    >
      <span className="live-activity-focus-counter block">
        <span className={cn('live-activity-focus-aligned block text-chat-foreground', className)}>
          {children}
        </span>
      </span>
    </span>
  )
}
