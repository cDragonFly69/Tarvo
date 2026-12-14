import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import type { BotItemActivityEntry } from '../../../../../shared/bots/bot-item-activity'
import { NativeChatMessageTimestamp } from '../../native-chat/messages/rows/NativeChatMessageTimestamp'

export function BotItemActivityNoiseGroup({
  entries,
  renderEvent
}: {
  entries: readonly Extract<BotItemActivityEntry, { kind: 'event' }>[]
  renderEvent: (entry: Extract<BotItemActivityEntry, { kind: 'event' }>) => React.JSX.Element
}): React.JSX.Element {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  return (
    <div
      data-bot-item-noise-group=""
      className="relative py-[3px] text-xs text-muted-foreground/80"
    >
      <button
        type="button"
        data-bot-item-noise-toggle=""
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="flex items-center gap-1.5 rounded px-1 py-0.5 text-[11px] hover:bg-accent/50 hover:text-foreground"
      >
        <ChevronRight
          className={
            open
              ? 'size-3 shrink-0 rotate-90 transition-transform'
              : 'size-3 shrink-0 transition-transform'
          }
          aria-hidden="true"
        />
        <span>
          {t('bots.items.activity.foldedNoise', '已折叠 {{count}} 条底层环境提示', {
            count: entries.length
          })}
        </span>
      </button>
      {open ? (
        <div data-bot-item-noise-entries="" className="mt-1 flex flex-col gap-0.5 pl-5">
          {entries.map((entry) => (
            <div key={entry.key} className="flex min-w-0 items-start gap-x-2 py-0.5 text-[11px]">
              <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">{renderEvent(entry)}</div>
              <NativeChatMessageTimestamp
                timestamp={entry.at}
                className="shrink-0 text-2xs text-muted-foreground"
              />
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}
