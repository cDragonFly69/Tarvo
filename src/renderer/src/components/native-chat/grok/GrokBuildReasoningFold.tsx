import { ChevronRight } from 'lucide-react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { formatGrokBuildDuration } from './grok-build-duration'

/** Borderless “思考结果 >” row. The chevron is the only affordance. */
export function GrokBuildReasoningFold({
  open,
  onOpenChange,
  seconds,
  children
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Set once the thought has a finished span. */
  seconds: number | null
  children: React.ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const label =
    seconds == null
      ? t('components.native-chat.grok.result', 'Thinking result')
      : t('components.native-chat.grok.thoughtFor', 'Thought for {{duration}}', {
          duration: formatGrokBuildDuration(seconds, locale)
        })
  return (
    <Collapsible open={open} onOpenChange={onOpenChange} data-grok-build-thought="">
      <CollapsibleTrigger asChild>
        <button
          type="button"
          className="group/grok-thought flex min-h-6 items-center gap-1 border-0 bg-transparent p-0 text-left text-chat-summary text-chat-foreground-faint hover:text-chat-foreground"
        >
          <span>{label}</span>
          <ChevronRight
            aria-hidden
            className={cn(
              'size-3 shrink-0 opacity-70 transition-transform group-hover/grok-thought:opacity-100 motion-reduce:transition-none',
              open && 'rotate-90 opacity-100'
            )}
          />
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent animation="height">{children}</CollapsibleContent>
    </Collapsible>
  )
}
