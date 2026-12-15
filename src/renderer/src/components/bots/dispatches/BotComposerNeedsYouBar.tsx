import React from 'react'
import { AlertTriangle, ChevronRight, Folder } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { openBotHomeTab } from '@/lib/bot-catalog'
import type { Bot } from '../../../../../shared/bot-types'
import { useBotNow } from '../use-bot-now'
import { botActivityRowTitle } from '../bot-activity-row-title'
import { openBotSession } from '../bot-session-open'
import { botWorkerRowOpener } from '../bot-worker-open'
import { botTarget } from '@/lib/bot-hosts'
import { useBotItems } from '../items/use-bot-items'
import { openBotItem } from '../items/bot-item-open'
import { drillIntoBotDispatch, useBotDispatches } from './bot-dispatches-model'

function openBotActivityPanel(): void {
  const { setRightSidebarTab, setRightSidebarOpen } = useAppStore.getState()
  setRightSidebarTab('bot-activity')
  setRightSidebarOpen(true)
}

/**
 * Layer 2 (Floating "⚠️ 需你确认" bar right above the Bot main chat composer):
 * Surfaces high-priority `needs_you` asks immediately (no debounce) with clear source
 * attribution (task + project badge) and instant one-click actions.
 */
export function BotComposerNeedsYouBar({ bot }: { bot: Bot }): React.JSX.Element | null {
  const t = useTranslate()
  const now = useBotNow(bot)
  const dispatches = useBotDispatches(bot)
  const itemsRead = useBotItems(bot)

  const workerNeeds = dispatches.needsYou
  const linkedItemUids = new Set(
    workerNeeds.map((entry) => entry.itemUid).filter((uid): uid is string => Boolean(uid))
  )
  const itemNeeds = (itemsRead.read?.items ?? []).filter(
    (item) => item.status === 'needs_you' && !linkedItemUids.has(item.uid)
  )
  const totalNeeds = now.needs.length + workerNeeds.length + itemNeeds.length

  if (totalNeeds === 0) {
    return null
  }

  return (
    <div
      data-bot-composer-needs-you=""
      role="region"
      aria-label={t('bots.needsYou.bannerLabel', '需你确认')}
      className="mx-auto mb-2 w-full max-w-3xl px-2"
    >
      <div className="rounded-xl border border-amber-500/35 bg-amber-500/[0.08] px-3 py-2 text-xs shadow-xs dark:bg-amber-400/[0.08]">
        <div className="flex items-center justify-between gap-2 pb-1.5">
          <div className="flex items-center gap-1.5 font-semibold text-amber-700 dark:text-amber-300">
            <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{t('bots.needsYou.heading', '需你确认 ({{count}})', { count: totalNeeds })}</span>
          </div>
          <button
            type="button"
            onClick={openBotActivityPanel}
            className="text-[11px] font-medium text-amber-700/80 transition-colors hover:text-amber-700 hover:underline dark:text-amber-300/80 dark:hover:text-amber-300"
          >
            {t('bots.needsYou.viewAll', '全部待办')}
          </button>
        </div>

        <div className="flex flex-col gap-1.5">
          {workerNeeds.slice(0, 3).map((entry) => (
            <div
              key={entry.id}
              data-bot-needs-you-item={entry.worktreeId}
              className="flex items-center gap-2 rounded-lg bg-background/75 px-2.5 py-1.5 ring-1 ring-amber-500/20"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="truncate font-medium text-foreground">{entry.title}</span>
                  {entry.projectName ? (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-[10.5px] text-muted-foreground">
                      <Folder className="size-2.5 shrink-0" aria-hidden="true" />
                      <span className="max-w-[100px] truncate">{entry.projectName}</span>
                    </span>
                  ) : null}
                </div>
                {entry.summary ? (
                  <p className="truncate text-[11px] text-muted-foreground">{entry.summary}</p>
                ) : null}
              </div>
              <button
                type="button"
                data-bot-needs-you-action={entry.worktreeId}
                onClick={() => drillIntoBotDispatch(bot, entry.worktreeId)}
                className="inline-flex shrink-0 items-center gap-0.5 rounded-md bg-amber-500/15 px-2 py-1 text-[11.5px] font-medium text-amber-800 transition-colors hover:bg-amber-500/25 dark:text-amber-200"
              >
                <span>{t('bots.needsYou.respondNow', '立即处理')}</span>
                <ChevronRight className="size-3" aria-hidden="true" />
              </button>
            </div>
          ))}

          {itemNeeds.slice(0, Math.max(0, 3 - workerNeeds.length)).map((item) => (
            <div
              key={item.uid}
              data-bot-needs-you-item={item.uid}
              className="flex items-center gap-2 rounded-lg bg-background/75 px-2.5 py-1.5 ring-1 ring-amber-500/20"
            >
              <div className="min-w-0 flex-1">
                <span className="block truncate font-medium text-foreground">{item.title}</span>
                <span className="block truncate text-[11px] text-muted-foreground">
                  {t('bots.needs.waiting', '等待你的回复或审批')}
                </span>
              </div>
              <button
                type="button"
                data-bot-needs-you-action={item.uid}
                onClick={() => openBotItem(bot, item.uid)}
                className="inline-flex shrink-0 items-center gap-0.5 rounded-md bg-amber-500/15 px-2 py-1 text-[11.5px] font-medium text-amber-800 transition-colors hover:bg-amber-500/25 dark:text-amber-200"
              >
                <span>{t('bots.needsYou.respondNow', '立即处理')}</span>
                <ChevronRight className="size-3" aria-hidden="true" />
              </button>
            </div>
          ))}

          {now.needs
            .slice(0, Math.max(0, 3 - workerNeeds.length - itemNeeds.length))
            .map((need) => {
              if (need.kind === 'session') {
                const title = botActivityRowTitle(need.row)
                const opener =
                  need.row.kind === 'worker'
                    ? botWorkerRowOpener(need.row, botTarget(bot))
                    : () => {
                        if (need.row.kind !== 'worker' && need.row.sessionId) {
                          void openBotSession(bot, need.row.sessionId)
                        } else {
                          void openBotHomeTab(bot)
                        }
                      }
                return (
                  <div
                    key={need.key}
                    data-bot-needs-you-item={need.key}
                    className="flex items-center gap-2 rounded-lg bg-background/75 px-2.5 py-1.5 ring-1 ring-amber-500/20"
                  >
                    <div className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-foreground">{title}</span>
                      <span className="block truncate text-[11px] text-muted-foreground">
                        {t('bots.needs.waiting', '等待你的回复或审批')}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => opener?.()}
                      className="inline-flex shrink-0 items-center gap-0.5 rounded-md bg-amber-500/15 px-2 py-1 text-[11.5px] font-medium text-amber-800 transition-colors hover:bg-amber-500/25 dark:text-amber-200"
                    >
                      <span>{t('bots.needsYou.respondNow', '立即处理')}</span>
                      <ChevronRight className="size-3" aria-hidden="true" />
                    </button>
                  </div>
                )
              }
              if (need.kind === 'side-chat') {
                return (
                  <div
                    key={need.key}
                    data-bot-needs-you-item={need.key}
                    className="flex items-center gap-2 rounded-lg bg-background/75 px-2.5 py-1.5 ring-1 ring-amber-500/20"
                  >
                    <div className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-foreground">
                        {need.title}
                      </span>
                      <span className="block truncate text-[11px] text-muted-foreground">
                        {t('bots.needs.waiting', '等待你的回复或审批')}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void openBotSession(bot, need.sessionId)}
                      className="inline-flex shrink-0 items-center gap-0.5 rounded-md bg-amber-500/15 px-2 py-1 text-[11.5px] font-medium text-amber-800 transition-colors hover:bg-amber-500/25 dark:text-amber-200"
                    >
                      <span>{t('bots.needsYou.respondNow', '立即处理')}</span>
                      <ChevronRight className="size-3" aria-hidden="true" />
                    </button>
                  </div>
                )
              }
              return (
                <div
                  key={need.key}
                  data-bot-needs-you-item={need.key}
                  className="flex items-center gap-2 rounded-lg bg-background/75 px-2.5 py-1.5 ring-1 ring-amber-500/20"
                >
                  <span className="min-w-0 flex-1 truncate font-medium text-foreground">
                    {t('bots.needs.waiting', '有待你确认的请求')}
                  </span>
                  <button
                    type="button"
                    onClick={openBotActivityPanel}
                    className="inline-flex shrink-0 items-center gap-0.5 rounded-md bg-amber-500/15 px-2 py-1 text-[11.5px] font-medium text-amber-800 transition-colors hover:bg-amber-500/25 dark:text-amber-200"
                  >
                    <span>{t('bots.needsYou.open', '查看')}</span>
                    <ChevronRight className="size-3" aria-hidden="true" />
                  </button>
                </div>
              )
            })}
        </div>
      </div>
    </div>
  )
}
