import { useEffect, useRef, useState } from 'react'
import { AlarmClock, Check, ChevronDown, ArrowUpRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useNow } from '@/lib/window-activity/use-now'
import { useTranslate } from '@/i18n/use-translate'
import type { Bot } from '../../../../../shared/bot-types'
import {
  botItemPickerStatuses,
  formatBotItemNumber,
  isBotItemLive,
  isBotItemSnoozed,
  isOpenBotItemStatus,
  type BotItem,
  type BotItemStatus
} from '../../../../../shared/bots/bot-items'
import { openBotSession } from '../bot-session-open'
import { BotItemLinkChips } from './BotItemLinkChips'
import { BotItemStatusIcon } from './BotItemStatusIcon'
import { BotItemSnoozeMenuItems, type BotItemSnoozing } from './BotItemSnooze'
import { formatBotItemSnoozeTime } from './bot-item-snooze-time'
import { botItemPickName, botItemStatusName } from './bot-item-status-name'
import { botHostTakes } from '../bot-host-capability'
import { BOTS_ITEM_WAITING_CAPABILITY } from '../../../../../shared/bot-runtime-capabilities'
import { NativeChatMessageTimestamp } from '../../native-chat/messages/rows/NativeChatMessageTimestamp'

const CREATED_SLOT = '\u0000'

export function BotItemHeader({
  bot,
  item,
  chatTitle,
  deleted,
  onStatus,
  snoozing,
  scrollRef
}: {
  bot: Bot
  item: BotItem
  chatTitle: string
  /** Gone from the host: its status can no longer change. */
  deleted: boolean
  onStatus: (to: BotItemStatus) => void
  snoozing: BotItemSnoozing
  /** The item's scroller: a control Tab reaches is scrolled clear of this header, not under it. */
  scrollRef: React.RefObject<HTMLDivElement | null>
}): React.JSX.Element {
  const t = useTranslate()
  const header = useRef<HTMLDivElement | null>(null)
  const sticky = useScrollPaddingBelow(scrollRef, header)
  const now = useNow(60_000)
  const snoozed = isBotItemSnoozed(item, now)
  const createdValid = !Number.isNaN(new Date(item.createdAt).getTime())
  const [createdBefore = '', createdAfter = ''] = createdValid
    ? t('bots.items.created', 'Created {{when}}', { when: CREATED_SLOT }).split(CREATED_SLOT)
    : []
  return (
    <div
      ref={header}
      className="top-0 z-10 flex shrink-0 flex-col gap-2 bg-background px-5 pt-1 pb-2"
      style={{ position: sticky ? 'sticky' : 'relative' }}
    >
      <div>
        <h2
          title={`${formatBotItemNumber(item.number)} ${item.title}`}
          className="text-balance text-lg font-semibold leading-snug text-foreground [overflow-wrap:anywhere]"
        >
          {item.title}
        </h2>
        <div className="mt-2 flex min-w-0 flex-wrap items-center gap-2">
          <StatusMenu
            item={item}
            waiting={botHostTakes(bot, BOTS_ITEM_WAITING_CAPABILITY)}
            disabled={deleted}
            onStatus={onStatus}
            snoozing={snoozing}
          />
          <button
            type="button"
            onClick={() => openBotSession(bot, item.chat.id)}
            className="flex min-h-8 min-w-0 max-w-[45%] items-center gap-1 text-xs text-muted-foreground hover:text-foreground hover:underline"
          >
            <span className="truncate">{chatTitle}</span>
            <ArrowUpRight className="size-3.5 shrink-0" />
          </button>
          {createdValid ? (
            <span className="flex items-center gap-1 text-xs text-muted-foreground">
              {createdBefore.trim() ? <span>{createdBefore.trim()}</span> : null}
              <NativeChatMessageTimestamp
                timestamp={item.createdAt}
                className="shrink-0 text-muted-foreground"
              />
              {createdAfter.trim() ? <span>{createdAfter.trim()}</span> : null}
            </span>
          ) : null}
        </div>
        {snoozed && item.snoozedUntil !== null ? (
          <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            <AlarmClock className="size-3 shrink-0" />
            <span className="min-w-0 truncate">
              {t('bots.items.snooze.until', 'Snoozed until {{when}}', {
                when: formatBotItemSnoozeTime(item.snoozedUntil, now)
              })}
            </span>
            <Button
              variant="outline"
              size="xs"
              className="ml-auto h-[22px]"
              disabled={deleted}
              onClick={() => snoozing.snooze([item], null)}
            >
              {t('bots.items.snooze.unsnooze', 'Unsnooze')}
            </Button>
          </div>
        ) : null}
      </div>
      <BotItemLinkChips bot={bot} links={item.links} chat={chatTitle} />
    </div>
  )
}

/** Keyboard focus and scroll-into-view stop below the header rather than under it. Measured when the
 *  header changes size, never on scroll. */
function useScrollPaddingBelow(
  scrollRef: React.RefObject<HTMLDivElement | null>,
  header: React.RefObject<HTMLDivElement | null>
): boolean {
  const [pinned, setPinned] = useState(true)
  useEffect(() => {
    const root = scrollRef.current
    const node = header.current
    if (!root || !node || typeof ResizeObserver === 'undefined') {
      return
    }
    const previous = root.style.scrollPaddingTop
    const measure = (): void => {
      const height = node.getBoundingClientRect().height
      const sticky = height < root.clientHeight / 2
      setPinned(sticky)
      root.style.scrollPaddingTop = sticky ? `${height}px` : ''
    }
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    observer.observe(root)
    measure()
    return () => {
      observer.disconnect()
      root.style.scrollPaddingTop = previous
    }
  }, [scrollRef, header])
  return pinned
}

function StatusMenu({
  item,
  waiting,
  disabled,
  onStatus,
  snoozing
}: {
  item: BotItem
  /** The item's host has Waiting. */
  waiting: boolean
  disabled: boolean
  onStatus: (to: BotItemStatus) => void
  snoozing: BotItemSnoozing
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="xs" className="-ml-1.5 shrink-0" disabled={disabled}>
          <BotItemStatusIcon status={item.status} live={isBotItemLive(item)} />
          {botItemStatusName(item.status, t)}
          <ChevronDown className="size-3 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {botItemPickerStatuses(waiting).map((status) => (
          <DropdownMenuItem
            key={status}
            // Waiting again edits what it waits on.
            disabled={status === item.status && status !== 'waiting'}
            onSelect={() => onStatus(status)}
          >
            <span className="flex w-4 justify-center">
              <BotItemStatusIcon status={status} />
            </span>
            <span className="flex-1">{botItemPickName(status, t)}</span>
            {status === item.status ? <Check className="size-3" /> : null}
          </DropdownMenuItem>
        ))}
        {isOpenBotItemStatus(item.status) ? (
          <>
            <DropdownMenuSeparator />
            <BotItemSnoozeMenuItems items={[item]} snoozing={snoozing} />
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
