import { useState } from 'react'
import { ChevronDown, LayoutPanelLeft, Plus } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { openBotHomeTab, useBots } from '@/lib/bot-catalog'
import { openBotDispatchItemDetail } from '../dispatches/bot-dispatch-navigation'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import type { Bot } from '../../../../../shared/bot-types'
import { BotAvatar } from '../BotAvatar'
import { openBotHomePanelFromSidebar } from '../BotRow'
import { LazyNewBotDialog } from '../lazy-bot-dialogs'
import './bot-home-banner.css'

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
              {t('bots.section.newBot', 'New Tbot')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {newBotOpen ? <LazyNewBotDialog open={newBotOpen} onOpenChange={setNewBotOpen} /> : null}
    </>
  )
}
