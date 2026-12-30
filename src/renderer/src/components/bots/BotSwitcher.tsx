import React, { useState } from 'react'
import { Check, ChevronDown, Plus, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import { isSameBot } from '@/lib/bot-hosts'
import { useAppStore } from '@/store'
import type { Bot } from '../../../../shared/bot-types'
import { BotAvatar } from './BotAvatar'
import { BotRowLineText, useBotRowLine } from './BotRowActivityLine'
import { BotStatusFace } from './BotStatusFace'
import { LazyNewBotDialog } from './lazy-bot-dialogs'
import { openBotFromNavigation } from './open-bot-from-navigation'
import { useListedBotFacts, type ListedBotFact } from './use-listed-bot-facts'

const MAX_FANNED = 4
const noDrag = { WebkitAppRegion: 'no-drag' } as React.CSSProperties

function BotOption({
  fact,
  current,
  onPick
}: {
  fact: ListedBotFact
  current: boolean
  onPick: (bot: Bot) => void
}): React.JSX.Element {
  const t = useTranslate()
  const { line, limit, now } = useBotRowLine(fact.bot, fact.home)
  return (
    <button
      type="button"
      data-bot-switch-option={fact.bot.id}
      aria-current={current ? 'true' : undefined}
      onClick={() => onPick(fact.bot)}
      className="flex w-full min-w-0 items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:outline-none aria-current:bg-accent"
    >
      <BotStatusFace fact={fact} className="size-9 rounded-[10px]" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-semibold">{fact.bot.name}</span>
        <span className="block truncate text-xs text-muted-foreground">
          <BotRowLineText
            line={line}
            limit={limit}
            now={now}
            fallback={t('bots.row.idle', 'Idle')}
          />
        </span>
      </span>
      {current ? <Check aria-hidden className="size-4 shrink-0" /> : null}
    </button>
  )
}

/**
 * The bot page's title: the name opens every bot with what it is doing now, and the other faces stay
 * tucked beside it, spreading under the pointer for a one-click switch.
 */
export function BotSwitcher({ bot }: { bot: Bot }): React.JSX.Element {
  const t = useTranslate()
  const facts = useListedBotFacts()
  const openBotsPage = useAppStore((s) => s.openBotsPage)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [newBotOpen, setNewBotOpen] = useState(false)
  const others = facts.filter((fact) => !isSameBot(fact.bot, bot))
  const wanted = query.trim().toLowerCase()
  const matches = facts.filter((fact) => fact.bot.name.toLowerCase().includes(wanted))
  const label = t('bots.switcher.title', 'Switch Tbot')
  const pick = (next: Bot): void => {
    setOpen(false)
    if (!isSameBot(next, bot)) {
      void openBotFromNavigation(next)
    }
  }
  return (
    <div data-bot-switcher="" className="my-auto flex min-w-0 items-center" style={noDrag}>
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next)
          setQuery('')
        }}
      >
        <PopoverTrigger asChild>
          <button
            type="button"
            title={label}
            className="group/switch ml-1 flex h-8 min-w-0 items-center gap-2 rounded-lg pr-2 pl-1.5 text-[13.5px] font-semibold transition-colors hover:bg-accent data-[state=open]:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span
              key={`${bot.hostId}:${bot.id}`}
              className="flex min-w-0 items-center gap-2 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-1 motion-safe:duration-200"
            >
              <BotAvatar bot={bot} className="size-6 shrink-0 rounded-lg text-2xs" />
              <span className="truncate">{bot.name}</span>
            </span>
            <ChevronDown
              aria-hidden
              className="size-3.5 shrink-0 text-muted-foreground transition-transform group-data-[state=open]/switch:rotate-180 motion-reduce:transition-none"
            />
          </button>
        </PopoverTrigger>
        <PopoverContent
          tone="menu"
          align="start"
          sideOffset={6}
          aria-label={label}
          className="w-[348px] max-w-[calc(100vw-1rem)]"
        >
          <label className="flex h-9 items-center gap-2 px-2.5 text-muted-foreground">
            <Search aria-hidden className="size-4 shrink-0" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.nativeEvent.isComposing && matches[0]) {
                  event.preventDefault()
                  pick(matches[0].bot)
                }
              }}
              placeholder={t('bots.switcher.search', 'Switch to…')}
              className="min-w-0 flex-1 bg-transparent text-[13px] text-foreground outline-none placeholder:text-muted-foreground"
            />
          </label>
          <div className="scrollbar-sleek flex max-h-[50vh] flex-col gap-0.5 overflow-y-auto">
            {matches.map((fact) => (
              <BotOption
                key={`${fact.bot.hostId}:${fact.bot.id}`}
                fact={fact}
                current={isSameBot(fact.bot, bot)}
                onPick={pick}
              />
            ))}
            {matches.length === 0 ? (
              <p className="px-2.5 py-3 text-xs text-muted-foreground">
                {t('bots.switcher.none', 'No Tbot with that name')}
              </p>
            ) : null}
          </div>
          <div className="mt-1.5 flex items-center justify-between border-t border-border pt-1">
            <Button
              type="button"
              variant="ghost-muted"
              size="sm"
              onClick={() => {
                setOpen(false)
                setNewBotOpen(true)
              }}
            >
              <Plus aria-hidden />
              {t('bots.section.newBot', 'New Tbot')}
            </Button>
            <Button
              type="button"
              variant="ghost-muted"
              size="sm"
              onClick={() => {
                setOpen(false)
                openBotsPage()
              }}
            >
              {t('bots.switcher.manage', 'Manage all')}
            </Button>
          </div>
        </PopoverContent>
      </Popover>
      {others.length > 0 ? (
        <span className="group/fan flex shrink-0 items-center px-1.5 py-1">
          {others.slice(0, MAX_FANNED).map((fact, index) => (
            <button
              key={`${fact.bot.hostId}:${fact.bot.id}`}
              type="button"
              data-bot-switch-face={fact.bot.id}
              title={fact.bot.name}
              aria-label={t('bots.switcher.to', 'Switch to {{name}}', { name: fact.bot.name })}
              onClick={() => pick(fact.bot)}
              style={{ zIndex: MAX_FANNED - index }}
              className="relative -ml-1.5 rounded-md transition-[margin] duration-200 ease-out first:ml-0 group-hover/fan:ml-1.5 group-focus-within/fan:ml-1.5 group-hover/fan:first:ml-0 group-focus-within/fan:first:ml-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
            >
              <BotStatusFace
                fact={fact}
                className="size-[21px] rounded-[7px] text-3xs ring-2 ring-background"
              />
            </button>
          ))}
        </span>
      ) : null}
      {newBotOpen ? (
        <React.Suspense fallback={null}>
          <LazyNewBotDialog open={newBotOpen} onOpenChange={setNewBotOpen} />
        </React.Suspense>
      ) : null}
    </div>
  )
}
