import { useState } from 'react'
import { ChevronDown, LayoutPanelLeft, Plus } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { openBotHomeTab, useBots } from '@/lib/bot-catalog'
import {
  drillIntoBotDispatch,
  openBotDispatchItemDetail
} from '../dispatches/bot-dispatch-navigation'
import { usePageDispatches } from '../dispatches/bot-dispatches-model'
import { structuredAgentSessionStatusPaneKey } from '../../../../../shared/agent-session/view/structured-agent-session-tab'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { Bot } from '../../../../../shared/bot-types'
import { BotAvatar } from '../BotAvatar'
import { openBotHomePanelFromSidebar } from '../BotRow'
import { LazyNewBotDialog } from '../lazy-bot-dialogs'
import './bot-home-banner.css'

function BotWorkerDotCluster({ bot }: { bot: Bot }): React.JSX.Element {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const { running, needsYou, completed } = usePageDispatches()
  const replying = useAppStore(
    (s) =>
      !!bot.chatSessionId &&
      s.agentStatusByPaneKey.get(structuredAgentSessionStatusPaneKey(bot.chatSessionId))?.state ===
        'working'
  )
  const label = needsYou.length
    ? t('bots.dispatches.attention', '{{count}} awaiting approval', { count: needsYou.length })
    : replying
      ? t('bots.dispatches.replying', 'Replying')
      : running.length
        ? t('bots.dispatches.workers', 'Workers {{count}}', { count: running.length })
        : t('bots.dispatches.idle', 'Idle')
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-bot-home-banner-dots=""
          onClick={(event) => event.stopPropagation()}
        >
          <span
            aria-hidden
            className={
              needsYou.length
                ? 'size-2 rounded-full bg-agent-question'
                : replying || running.length
                  ? 'size-2 rounded-full bg-agent-working'
                  : 'size-2 rounded-full bg-muted-foreground'
            }
          />
          {label}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72" onClick={(event) => event.stopPropagation()}>
        <button
          type="button"
          className="flex min-h-8 w-full items-center justify-between rounded-md px-2 text-xs hover:bg-accent"
          onClick={() => {
            setOpen(false)
            openBotDispatchItemDetail(bot, null)
          }}
        >
          {t('bots.dispatches.overview', 'Task overview')}
          <LayoutPanelLeft className="size-4" />
        </button>
        <div className="scrollbar-sleek max-h-64 overflow-y-auto">
          {[...needsYou, ...running, ...completed].map((entry) => (
            <button
              key={entry.id}
              type="button"
              onClick={() => {
                setOpen(false)
                drillIntoBotDispatch(bot, entry)
              }}
              className="flex min-h-8 w-full items-center gap-2 rounded-md px-2 text-left text-xs hover:bg-accent"
            >
              <span
                aria-hidden
                className={
                  entry.bucket === 'needs-you'
                    ? 'size-1.5 shrink-0 rounded-full bg-agent-question'
                    : entry.bucket === 'running'
                      ? 'size-1.5 shrink-0 rounded-full bg-agent-working'
                      : 'size-1.5 shrink-0 rounded-full bg-muted-foreground'
                }
              />
              <span className="truncate">{entry.title}</span>
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}

export function BotHomeBanner({ bot }: { bot: Bot }): React.JSX.Element {
  const t = useTranslate()
  const bots = useBots()
  const [newBotOpen, setNewBotOpen] = useState(false)

  const openBotActivityPanel = (): void => openBotDispatchItemDetail(bot, null)
  return (
    <>
      <div data-bot-home-banner="">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              data-bot-home-banner-trigger=""
              aria-label={t('bots.tabs.homeBanner', "Open {{name}}'s page", { name: bot.name })}
              onClick={(event) => event.stopPropagation()}
            >
              <BotAvatar bot={bot} className="size-7 shrink-0 rounded-lg text-3xs" />
              <span data-bot-home-banner-name="">{bot.name}</span>
              <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="center"
            sideOffset={8}
            className="w-60"
            onClick={(event) => event.stopPropagation()}
          >
            {bots.map((entry) => {
              const current = entry.id === bot.id && entry.hostId === bot.hostId
              return (
                <DropdownMenuItem
                  key={`${entry.hostId}:${entry.id}`}
                  onSelect={() => {
                    if (current) {
                      openBotActivityPanel()
                      return
                    }
                    void openBotHomeTab(entry)
                    openBotHomePanelFromSidebar(entry, () => {})
                  }}
                >
                  <BotAvatar bot={entry} className="size-5 shrink-0 rounded-full text-3xs" />
                  <span className="min-w-0 flex-1 truncate font-medium">{entry.name}</span>
                  {current ? (
                    <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-foreground/70" />
                  ) : null}
                </DropdownMenuItem>
              )
            })}
            {bots.length > 0 ? <DropdownMenuSeparator /> : null}
            <DropdownMenuItem onSelect={openBotActivityPanel}>
              <LayoutPanelLeft className="size-3.5" />
              {t('bots.homeBanner.openPanel', 'Open bot overview')}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setNewBotOpen(true)}>
              <Plus className="size-3.5" />
              {t('bots.section.newBot', 'New bot')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <BotWorkerDotCluster bot={bot} />
      </div>
      {newBotOpen ? <LazyNewBotDialog open={newBotOpen} onOpenChange={setNewBotOpen} /> : null}
    </>
  )
}
