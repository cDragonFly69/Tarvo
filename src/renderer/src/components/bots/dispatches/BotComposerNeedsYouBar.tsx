import { useState } from 'react'
import { CircleAlert, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { useNow } from '@/lib/window-activity/use-now'
import { openBotHomeTab } from '@/lib/bot-catalog'
import type { Bot } from '../../../../../shared/bot-types'
import { botItemGroupOf, botItemStaleDays } from '../../../../../shared/bots/bot-item-groups'
import { useBotNow } from '../use-bot-now'
import { botActivityRowTitle } from '../bot-activity-row-title'
import { openBotSession } from '../bot-session-open'
import { botWorkerRowOpener } from '../bot-worker-open'
import { botTarget } from '@/lib/bot-hosts'
import { useBotItems } from '../items/use-bot-items'
import { drillIntoBotDispatch, openBotDispatchItemDetail } from './bot-dispatch-navigation'
import { usePageDispatches } from './bot-dispatches-model'

export function BotComposerNeedsYouBar({ bot }: { bot: Bot }): React.JSX.Element | null {
  const t = useTranslate()
  const now = useBotNow(bot)
  const { needsYou } = usePageDispatches()
  const items = useBotItems(bot).read?.items
  const time = useNow(60_000)
  const [expanded, setExpanded] = useState(false)
  const overview = (): void => openBotDispatchItemDetail(bot, null)
  const actions = new Map<string, { title: string; open: () => void }>()
  for (const entry of needsYou) {
    const uid = entry.itemNeedsOwner && entry.itemUid
    actions.set(uid || entry.id, {
      title: entry.title,
      open: uid ? () => openBotDispatchItemDetail(bot, uid) : () => drillIntoBotDispatch(bot, entry)
    })
  }
  for (const item of items ?? []) {
    if (botItemGroupOf(item, botItemStaleDays(bot.itemsStale), time) === 'needs_you') {
      actions.set(item.uid, {
        title: item.title,
        open: () => openBotDispatchItemDetail(bot, item.uid)
      })
    }
  }
  for (const need of now.needs) {
    if (need.kind === 'session') {
      const { row } = need
      if (
        row.kind === 'worker' &&
        needsYou.some(
          (entry) =>
            entry.worker?.key === row.key || (row.dispatchId && entry.dispatchId === row.dispatchId)
        )
      ) {
        continue
      }
      const open =
        row.kind === 'worker'
          ? botWorkerRowOpener(row, botTarget(bot))
          : () => (row.sessionId ? openBotSession(bot, row.sessionId) : void openBotHomeTab(bot))
      actions.set(need.key, { title: botActivityRowTitle(row), open: open ?? overview })
    } else if (need.kind === 'side-chat') {
      actions.set(need.key, { title: need.title, open: () => openBotSession(bot, need.sessionId) })
    } else {
      actions.set(need.key, {
        title:
          need.kind === 'chat'
            ? t('bots.items.homeChat', 'Home Chat')
            : t('bots.needsYou.request', 'A request needs your approval'),
        open: overview
      })
    }
  }
  if (!actions.size) {
    return null
  }
  return (
    <div data-bot-composer-needs-you-wrapper="" className="w-full px-3 sm:px-4">
      <div
        data-bot-composer-needs-you=""
        role="region"
        aria-label={t('bots.needsYou.bannerLabel', 'Needs you')}
        className="scrollbar-sleek mx-auto mb-2.5 max-h-[22vh] w-full max-w-(--chat-content-max-width) overflow-y-auto rounded-lg bg-status-warning-background px-3 py-1 text-xs"
      >
        {[...actions].slice(0, expanded ? actions.size : 1).map(([key, action], index) => (
          <div
            key={key}
            data-bot-needs-you-item={key}
            className="flex min-h-9 min-w-0 items-center gap-2"
          >
            <CircleAlert className="size-4 shrink-0 text-status-warning-foreground" />
            {index === 0 && (
              <span className="shrink-0 whitespace-nowrap font-semibold">
                {t('bots.needsYou.bannerLabel', 'Needs you')}
              </span>
            )}
            <span className="min-w-0 flex-1 truncate">{action.title}</span>
            {index === 0 && actions.size > 1 && (
              <Button
                variant="ghost"
                size="xs"
                aria-expanded={expanded}
                onClick={() => setExpanded(!expanded)}
              >
                {expanded
                  ? t('bots.items.view.showLess', 'Show less')
                  : t('bots.needsYou.all', 'All {{count}}', { count: actions.size })}
              </Button>
            )}
            <Button variant="ghost" size="sm" onClick={action.open} data-bot-needs-you-action={key}>
              {t('bots.needsYou.respondNow', 'Respond now')}
              <ChevronRight />
            </Button>
          </div>
        ))}
      </div>
    </div>
  )
}
