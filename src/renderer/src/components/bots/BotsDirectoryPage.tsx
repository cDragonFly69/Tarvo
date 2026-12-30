import React, { useEffect, useMemo, useState } from 'react'
import { Bot as BotIcon, Plus, Search, Users, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { openBotHomeTab, useBotHomeWorkspaces, useBots } from '@/lib/bot-catalog'
import { openBotGroup } from '@/lib/bot-group-catalog'
import { useBotGroups } from '@/lib/bot-group-list'
import { getAgentLabel } from '@/lib/agent-catalog/agent-catalog'
import { useAppStore } from '@/store'
import type { Bot } from '../../../../shared/bot-types'
import type { BotGroup } from '../../../../shared/bots/bot-group'
import { BotAvatar } from './BotAvatar'
import { BotActivityIndicator } from './BotActivityIndicator'
import { useBotPreviewFacts } from './BotCollapsedPreview'
import { revealBotHome } from './BotHoverNeedsYou'
import { botErrorMessage } from './bot-presentation'
import { getHostKeyedBotSidebarEntries } from './bot-sidebar-entry-keys'
import { LazyNewBotDialog } from './lazy-bot-dialogs'

export default function BotsDirectoryPage(): React.JSX.Element {
  const t = useTranslate()
  const closeBotsPage = useAppStore((s) => s.closeBotsPage)
  const bots = useBots()
  const groups = useBotGroups()
  const folderWorkspaces = useBotHomeWorkspaces(bots, groups)
  const [query, setQuery] = useState('')
  const [newBotOpen, setNewBotOpen] = useState(false)

  useEffect(() => {
    if (newBotOpen) {
      return
    }
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key !== 'Escape' || event.defaultPrevented) {
        return
      }
      const target = event.target
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        (target instanceof HTMLElement && target.isContentEditable)
      ) {
        event.preventDefault()
        target.blur()
        return
      }
      event.preventDefault()
      closeBotsPage()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [closeBotsPage, newBotOpen])

  const botRows = useMemo(
    () =>
      getHostKeyedBotSidebarEntries(bots, [], folderWorkspaces).flatMap((entry) =>
        entry.kind === 'bot' ? [entry] : []
      ),
    [bots, folderWorkspaces]
  )
  const facts = useBotPreviewFacts(botRows)

  const normalizedQuery = query.trim().toLowerCase()
  const filteredFacts = useMemo(() => {
    if (!normalizedQuery) {
      return facts
    }
    return facts.filter(({ bot }) => {
      const agentName = getAgentLabel(bot.agent).toLowerCase()
      return bot.name.toLowerCase().includes(normalizedQuery) || agentName.includes(normalizedQuery)
    })
  }, [facts, normalizedQuery])

  const filteredGroups = useMemo(() => {
    if (!normalizedQuery) {
      return groups
    }
    return groups.filter((group) => group.name.toLowerCase().includes(normalizedQuery))
  }, [groups, normalizedQuery])

  const showSearch = facts.length + groups.length > 1

  const handleOpenBot = (bot: Bot): void => {
    void openBotHomeTab(bot)
      .then((opened) => {
        if (opened) {
          revealBotHome()
        }
      })
      .catch((error: unknown) => toast.error(botErrorMessage(error)))
  }

  const handleOpenGroup = (group: BotGroup): void => {
    void openBotGroup(group).catch((error: unknown) => toast.error(botErrorMessage(error)))
  }

  return (
    <div
      data-bots-directory-page=""
      className="scrollbar-sleek flex h-full min-h-0 flex-1 flex-col overflow-y-auto bg-background"
    >
      <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-6 py-8">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <h1 className="text-xl font-semibold tracking-tight text-foreground">
              {t('bots.directory.title', 'All bots')}
            </h1>
            <p className="text-sm text-muted-foreground">
              {t(
                'bots.directory.subtitle',
                'Open a bot to chat directly, or create a new one for a recurring task.'
              )}
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            data-bots-directory-new-bot=""
            onClick={() => setNewBotOpen(true)}
            className="gap-1.5 rounded-lg"
          >
            <Plus className="size-4" strokeWidth={2} aria-hidden="true" />
            {t('bots.section.newBot', 'New bot')}
          </Button>
        </header>

        {showSearch ? (
          <div className="relative flex items-center">
            <Search
              className="pointer-events-none absolute left-3 size-4 text-muted-foreground/70"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <input
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              data-bots-directory-search=""
              placeholder={t('bots.directory.searchPlaceholder', 'Search bots…')}
              aria-label={t('bots.directory.searchPlaceholder', 'Search bots…')}
              className="h-9 w-full rounded-lg border border-border/80 bg-muted/35 pl-9 pr-8 text-sm text-foreground placeholder:text-muted-foreground/70 focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
            />
            {query ? (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label={t('bots.directory.clearSearch', 'Clear search')}
                className="absolute right-2 inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            ) : null}
          </div>
        ) : null}

        {facts.length === 0 && groups.length === 0 ? (
          <div
            data-bots-directory-empty=""
            className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border/80 px-6 py-12 text-center"
          >
            <span className="grid size-10 place-items-center rounded-xl bg-muted text-muted-foreground">
              <BotIcon className="size-5" strokeWidth={1.75} aria-hidden="true" />
            </span>
            <div className="space-y-1">
              <p className="text-sm font-medium text-foreground">
                {t('bots.directory.emptyTitle', 'No bots yet')}
              </p>
              <p className="max-w-sm text-xs text-muted-foreground">
                {t(
                  'bots.directory.emptyDescription',
                  'Create a bot to handle ongoing chats, scheduled follow-ups, or team handoffs.'
                )}
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setNewBotOpen(true)}
              className="mt-1 gap-1.5 rounded-lg"
            >
              <Plus className="size-4" strokeWidth={2} aria-hidden="true" />
              {t('bots.section.newBot', 'New bot')}
            </Button>
          </div>
        ) : filteredFacts.length === 0 && filteredGroups.length === 0 ? (
          <div className="rounded-xl border border-border/70 px-6 py-10 text-center text-sm text-muted-foreground">
            {t('bots.directory.noMatches', 'No bots match your search.')}
          </div>
        ) : (
          <div className="flex flex-col gap-6">
            {filteredFacts.length > 0 ? (
              <section aria-label={t('bots.section.title', 'Bots')} className="space-y-2.5">
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {filteredFacts.map((fact) => {
                    const { bot } = fact
                    const statusSummary = bot.paused
                      ? t('bots.directory.paused', 'Paused')
                      : fact.activeWorkerCount > 0
                        ? t('bots.directory.activeTasks', '{{count}} active tasks', {
                            count: fact.activeWorkerCount,
                            defaultValue_one: '{{count}} active task'
                          })
                        : getAgentLabel(bot.agent)
                    return (
                      <button
                        key={`${bot.hostId}:${bot.id}`}
                        type="button"
                        data-bots-directory-card={bot.id}
                        onClick={() => handleOpenBot(bot)}
                        className="group flex items-center gap-3 rounded-xl border border-border/70 bg-card/50 p-3.5 text-left transition-colors hover:border-border hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <BotAvatar bot={bot} className="size-9 shrink-0 rounded-lg" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-sm font-medium text-foreground">
                              {bot.name}
                            </span>
                          </div>
                          <p className="mt-0.5 truncate text-xs text-muted-foreground">
                            {statusSummary}
                          </p>
                        </div>
                        <BotActivityIndicator
                          ownStatus={fact.own}
                          attention={fact.attention}
                          unread={fact.unread}
                          activeWorkerCount={fact.activeWorkerCount}
                          rolledStatus={fact.status}
                        />
                      </button>
                    )
                  })}
                </div>
              </section>
            ) : null}

            {filteredGroups.length > 0 ? (
              <section
                aria-label={t('bots.directory.groups', 'Bot groups')}
                className="space-y-2.5"
              >
                <h2 className="text-xs font-medium tracking-wide text-muted-foreground">
                  {t('bots.directory.groups', 'Bot groups')}
                </h2>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {filteredGroups.map((group) => (
                    <button
                      key={`${group.hostId}:${group.id}`}
                      type="button"
                      data-bots-directory-group-card={group.id}
                      onClick={() => handleOpenGroup(group)}
                      className="group flex items-center gap-3 rounded-xl border border-border/70 bg-card/50 p-3.5 text-left transition-colors hover:border-border hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
                        <Users className="size-4" strokeWidth={1.75} aria-hidden="true" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-foreground">
                          {group.name}
                        </span>
                        <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                          {t('bots.directory.groupMembers', '{{count}} bots', {
                            count: group.members.length,
                            defaultValue_one: '{{count}} bot'
                          })}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            ) : null}
          </div>
        )}
      </div>

      {newBotOpen ? (
        <React.Suspense fallback={null}>
          <LazyNewBotDialog open={newBotOpen} onOpenChange={(open) => setNewBotOpen(open)} />
        </React.Suspense>
      ) : null}
    </div>
  )
}
