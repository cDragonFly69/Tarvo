// An item's links as one or two lines of chips under its frozen title, so they stay in view while the
// owner reads and answers lower down. Each chip opens its link as its row in the full list would; the
// chips with no room go behind "+N", whose popover lists every link as full rows.
import { FileText, GitPullRequest, Hourglass, Link2 } from 'lucide-react'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import type { Bot } from '../../../../../shared/bot-types'
import type { BotItemLinkView } from '../../../../../shared/bots/bot-items'
import {
  BOT_ITEM_LINK_ROWS,
  botItemLinkPage,
  type BotItemLinkRow
} from '../../../../../shared/bots/bot-item-link-rows'
import { BotAppBrandLogo } from '../apps/BotAppBrandLogo'
import { openBotItemFile, type BotItemFileContext } from './bot-item-file-open'
import { BotItemChipButton as ChipButton } from './BotItemChipButton'
import { BotItemGitHubChip as GitHubChip } from './BotItemGitHubChip'
import {
  BotItemLinkRowList,
  useBotItemFileContext,
  useLinearTitle,
  useOpenWeb
} from './BotItemLinks'
import { useBotItemPrWorkspacesVisible } from './use-bot-item-live-pr'

export function BotItemLinkChips({
  bot,
  links,
  chat
}: {
  bot: Bot
  links: readonly BotItemLinkView[]
  /** The item's chat, as the overflow's worker rows name it. */
  chat: string
}): React.JSX.Element | null {
  // No links, no row, and nothing read for one.
  return links.length === 0 ? null : <LinkChips bot={bot} links={links} chat={chat} />
}

function LinkChips({
  bot,
  links,
  chat
}: {
  bot: Bot
  links: readonly BotItemLinkView[]
  chat: string
}): React.JSX.Element | null {
  const t = useTranslate()
  // Chips for the newest page only: an item holds up to 1,000 links, and two lines show far fewer.
  const linksWithoutWorkers = useMemo(
    () =>
      botItemLinkPage(links, Number.POSITIVE_INFINITY).rows.filter((row) => row.kind !== 'worker'),
    [links]
  )
  const total = linksWithoutWorkers.length
  const rows = useMemo(
    () => linksWithoutWorkers.slice(0, BOT_ITEM_LINK_ROWS),
    [linksWithoutWorkers]
  )
  useBotItemPrWorkspacesVisible(rows)
  const fileContext = useBotItemFileContext(bot)
  const list = useRef<HTMLUListElement | null>(null)
  const overflow = useRef<HTMLDivElement | null>(null)
  const shown = useChipsThatFit(list, rows)
  if (rows.length === 0) {
    return null
  }
  const rest = total - shown
  return (
    <div className="flex min-w-0 items-end gap-1">
      {/* Two lines tall, one in a short window; a chip past the last line is clipped, out of Tab and
          the accessibility tree, and "+N" lists it. Only a resize or a chip's own change measures again, never a scroll. */}
      <ul
        ref={list}
        aria-label={t('bots.items.view.links', 'Links')}
        className="relative flex max-h-[52px] min-w-0 flex-1 flex-wrap gap-1 overflow-hidden [@media(max-height:620px)]:max-h-6"
      >
        {rows.map((row, index) => (
          <li
            key={row.key}
            inert={index >= shown}
            aria-hidden={index >= shown || undefined}
            className="flex min-w-0 max-w-full"
          >
            <Chip row={row} fileContext={fileContext} />
          </li>
        ))}
      </ul>
      {rest > 0 ? (
        <Popover>
          <PopoverTrigger asChild>
            <Button
              variant="outline"
              size="xs"
              aria-label={t('bots.items.view.moreLinks', '{{count}} more links', {
                count: rest
              })}
            >
              <span className="tabular-nums">+{rest}</span>
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align="end"
            className="w-80"
            wheelScroll
            // The list takes focus, not its first row: a focused worker row opens its hover card over
            // the header. Tab goes on to the rows from here.
            onOpenAutoFocus={(event) => {
              event.preventDefault()
              overflow.current?.focus()
            }}
          >
            <div
              ref={overflow}
              tabIndex={-1}
              className="scrollbar-sleek max-h-60 overflow-y-auto p-1 outline-none"
            >
              <BotItemLinkRowList bot={bot} links={links} chat={chat} />
            </div>
          </PopoverContent>
        </Popover>
      ) : null}
    </div>
  )
}

/** How many chips, from the first, sit wholly inside the list's box. Read on mount and when the list or
 *  a chip changes size, never on scroll; a clipped chip has nothing to read later but its own box. */
function useChipsThatFit(
  list: React.RefObject<HTMLUListElement | null>,
  rows: readonly BotItemLinkRow[]
): number {
  const count = rows.length
  // A new set of chips is new elements to watch; a chip that only changes its text keeps its element.
  const keys = rows.map((row) => row.key).join('\n')
  const [shown, setShown] = useState(count)
  useLayoutEffect(() => {
    const root = list.current
    if (!root) {
      return
    }
    const measure = (): void => {
      const height = root.clientHeight
      const chips = Array.from(root.children).filter(
        (chip): chip is HTMLElement => chip instanceof HTMLElement
      )
      const firstClipped = chips.findIndex(
        (chip) => chip.offsetTop + chip.offsetHeight > height + 0.5
      )
      setShown(firstClipped === -1 ? chips.length : firstClipped)
    }
    measure()
    if (typeof ResizeObserver === 'undefined') {
      return
    }
    const observer = new ResizeObserver(measure)
    observer.observe(root)
    for (const chip of Array.from(root.children)) {
      observer.observe(chip)
    }
    return () => observer.disconnect()
  }, [list, keys])
  return Math.min(shown, count)
}

function Chip({
  row,
  fileContext
}: {
  row: Exclude<BotItemLinkRow, { kind: 'worker' }>
  fileContext: BotItemFileContext | undefined
}): React.JSX.Element {
  const t = useTranslate()
  switch (row.kind) {
    case 'github':
      return <GitHubChip row={row} />
    case 'server-pr':
      return (
        <ChipButton
          icon={<GitPullRequest className="size-3.5 text-muted-foreground" />}
          label={t('bots.items.link.serverPr', 'PR not shown for server work yet')}
          disabled
        />
      )
    case 'web':
      return <WebChip row={row} />
    case 'file':
      return <FileChip row={row} fileContext={fileContext} />
    case 'automation':
      return (
        <ChipButton
          icon={<Hourglass className="size-3.5 text-muted-foreground" />}
          label={row.name ?? t('bots.items.link.automation', 'Automation')}
          tip={
            row.active
              ? t('bots.items.link.automationOn', 'Will wake the agent for this item')
              : t('bots.items.link.automationEnded', 'Ended')
          }
          disabled={!row.active}
        />
      )
  }
}

function WebChip({ row }: { row: Extract<BotItemLinkRow, { kind: 'web' }> }): React.JSX.Element {
  const linearTitle = useLinearTitle(row.linear)
  const openWeb = useOpenWeb()
  return (
    <ChipButton
      icon={
        row.brand ? (
          <BotAppBrandLogo app={{ id: row.brand }} size="xs" />
        ) : (
          <Link2 className="size-3.5 text-muted-foreground" />
        )
      }
      label={linearTitle ?? row.title}
      suffix={linearTitle ? row.title : null}
      tip={row.tip}
      onClick={(event) => openWeb(row.url, event)}
    />
  )
}

function FileChip({
  row,
  fileContext
}: {
  row: Extract<BotItemLinkRow, { kind: 'file' }>
  fileContext: BotItemFileContext | undefined
}): React.JSX.Element {
  return (
    <ChipButton
      icon={<FileText className="size-3.5 text-muted-foreground" />}
      label={row.name}
      tip={row.path}
      disabled={!fileContext}
      onClick={() => {
        if (fileContext) {
          void openBotItemFile(row.path, fileContext)
        }
      }}
    />
  )
}
