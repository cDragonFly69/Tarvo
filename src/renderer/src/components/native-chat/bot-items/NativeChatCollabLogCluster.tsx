import { useState } from 'react'
import { ChevronDown, Layers } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { NativeChatMessage } from '../../../../../shared/native-chat/native-chat-types'
import { MessageRow } from '../messages/rows/NativeChatMessageRow'

/** Collapses >= 2 consecutive background collaboration log entries into a single expandable pill. */
export function NativeChatCollabLogCluster({
  notes,
  expandSignal,
  onScrollMessageToTop
}: {
  notes: readonly NativeChatMessage[]
  expandSignal: boolean
  onScrollMessageToTop: (el: HTMLElement) => void
}): React.JSX.Element {
  const t = useTranslate()
  const [expanded, setExpanded] = useState(false)

  if (notes.length < 2) {
    return (
      <div className="flex flex-col gap-1.5">
        {notes.map((note) => (
          <MessageRow
            key={note.id}
            message={note}
            expandSignal={expandSignal}
            onScrollMessageToTop={onScrollMessageToTop}
          />
        ))}
      </div>
    )
  }

  const isExpanded = expanded || expandSignal
  const summaryLabel = t(
    'components.native-chat.collabLog.summary',
    'Completed {{count}} background updates',
    { count: notes.length }
  )
  const toggleLabel = isExpanded
    ? t('components.native-chat.collabLog.collapse', 'Hide details')
    : t('components.native-chat.collabLog.expand', 'Show details')

  return (
    <div data-collab-log-cluster="" data-collab-log-count={notes.length} className="flex flex-col">
      <button
        type="button"
        data-collab-log-toggle=""
        aria-expanded={isExpanded}
        onClick={() => setExpanded((prev) => !prev)}
        className="inline-flex w-fit max-w-full items-center gap-1.5 rounded-full border border-border/70 bg-muted/45 px-2.5 py-1 text-xs text-muted-foreground transition-colors duration-150 hover:bg-muted/80 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Layers className="size-3.5 shrink-0 opacity-75" aria-hidden />
        <span className="truncate font-medium">{summaryLabel}</span>
        <span aria-hidden className="opacity-50">
          ·
        </span>
        <span className="shrink-0 text-chat-foreground">{toggleLabel}</span>
        <ChevronDown
          className={cn(
            'size-3 shrink-0 transition-transform duration-200 ease-out',
            isExpanded && 'rotate-180'
          )}
          aria-hidden
        />
      </button>
      {isExpanded ? (
        <div
          data-collab-log-entries=""
          className="mt-1.5 flex flex-col gap-1.5 border-l border-border/60 pl-3"
        >
          {notes.map((note) => (
            <MessageRow
              key={note.id}
              message={note}
              expandSignal={expandSignal}
              onScrollMessageToTop={onScrollMessageToTop}
            />
          ))}
        </div>
      ) : null}
    </div>
  )
}
