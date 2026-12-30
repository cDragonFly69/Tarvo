import { ChevronRight } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'

/** Steps shown before the older ones fold; one fold must hide more than its own line. */
export const RECENT_STEP_COUNT = 5
export const MIN_FOLDED_STEPS = 2

export function NativeChatEarlierStepsToggle({
  count,
  open,
  onToggle
}: {
  count: number
  open: boolean
  onToggle: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      data-native-chat-earlier-steps=""
      className="flex min-h-6 w-fit max-w-full items-center gap-1.5 rounded-md px-1.5 text-left text-chat-preview text-chat-foreground-faint transition-colors hover:text-chat-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <span className="flex size-4 shrink-0 items-center justify-center">
        <ChevronRight
          aria-hidden
          className={cn(
            'size-3 transition-transform motion-reduce:transition-none',
            open && 'rotate-90'
          )}
        />
      </span>
      <span className="truncate">
        {t('components.native-chat.tool.earlierSteps', '{{count}} earlier steps', {
          count,
          defaultValue_one: '{{count}} earlier step'
        })}
      </span>
    </button>
  )
}
