import { useMemo } from 'react'
import { useBotHomeWorkspaces, useBots } from '@/lib/bot-catalog'
import { useBotPreviewFacts } from './BotCollapsedPreview'
import { getHostKeyedBotSidebarEntries } from './bot-sidebar-entry-keys'

export type ListedBotFact = ReturnType<typeof useBotPreviewFacts>[number]

/** Every bot in sidebar order, with what each is doing. */
export function useListedBotFacts(): ListedBotFact[] {
  const bots = useBots()
  const homes = useBotHomeWorkspaces(bots, [])
  const rows = useMemo(
    () =>
      getHostKeyedBotSidebarEntries(bots, [], homes).flatMap((entry) =>
        entry.kind === 'bot' ? [entry] : []
      ),
    [bots, homes]
  )
  return useBotPreviewFacts(rows)
}
