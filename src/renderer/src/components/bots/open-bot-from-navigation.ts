import { toast } from 'sonner'
import { openBotHomeTab } from '@/lib/bot-catalog'
import { botRefKey } from '@/lib/bot-hosts'
import type { Bot } from '../../../../shared/bot-types'
import { botErrorMessage } from './bot-presentation'

const LAST_BOT_STORAGE_KEY = 'tavro.bots.last-opened'

/** The bot the sidebar's one entry returns to: the last opened, else the first listed. */
export function pickBotToReturnTo<T extends Pick<Bot, 'id' | 'hostId'>>(
  bots: readonly T[]
): T | undefined {
  let last: string | null = null
  try {
    last = window.localStorage.getItem(LAST_BOT_STORAGE_KEY)
  } catch {
    // Without storage the first bot opens.
  }
  return bots.find((bot) => botRefKey(bot) === last) ?? bots[0]
}

export async function openBotFromNavigation(bot: Bot): Promise<boolean> {
  try {
    const opened = await openBotHomeTab(bot)
    if (opened) {
      try {
        window.localStorage.setItem(LAST_BOT_STORAGE_KEY, botRefKey(bot))
      } catch {
        // Best effort: only the next return target is lost.
      }
    }
    return opened
  } catch (error) {
    toast.error(botErrorMessage(error))
    return false
  }
}
