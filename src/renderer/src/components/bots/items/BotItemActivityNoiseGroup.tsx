import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import type { SetupEntry } from './bot-item-activity-noise'
import { NativeChatMessageTimestamp } from '../../native-chat/messages/rows/NativeChatMessageTimestamp'

export function BotItemActivityNoiseGroup({
  entries,
  renderEvent
}: {
  entries: readonly SetupEntry[]
  renderEvent: (entry: SetupEntry) => React.JSX.Element
}): React.JSX.Element {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  return (
    <div
      data-bot-item-noise-group=""
      className="relative bg-background py-1 text-xs text-muted-foreground"
    >
      <button
        type="button"
        data-bot-item-noise-toggle=""
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="flex items-center gap-1.5 min-h-8 rounded-md px-1 text-[13px] hover:bg-accent hover:text-foreground"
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
          {t('bots.items.activity.setupGroup', 'Startup and status updates · {{count}}', {
            count: entries.length
          })}
        </span>
      </button>
      {open ? (
        <div data-bot-item-noise-entries="" className="mt-1 flex flex-col gap-0.5 pl-5">
          {entries.map((entry) => (
            <div key={entry.key} className="flex min-w-0 items-start gap-x-2 py-0.5 text-xs">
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
