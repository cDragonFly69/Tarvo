import { useBotHostOffline } from '@/lib/bot-host-views'
import { botRefKey } from '@/lib/bot-hosts'
import { useNow } from '@/lib/window-activity/use-now'
import { useTranslate } from '@/i18n/use-translate'
import type { Bot } from '../../../../../shared/bot-types'
import { BOT_ITEM_NO_FILTER } from '../../../../../shared/bots/bot-item-groups'
import { NO_ACTIVITY, useBotActivityAuthorityRead } from '../use-bot-activity'
import { useBotItemOpenRequest, usePublishShownBotItem } from './bot-item-open'
import { BotItemPane } from './BotItemPane'
import { BotItemActivityContext } from './BotItemWorkers'
import { useBotItemsShownList } from './use-bot-items-shown-list'
import { useBotItemWalk } from './use-bot-item-walk'
import { useBotItems } from './use-bot-items'

/** One of the bot's items over its conversation: read, acted on and commented on, then Back to the chat. */
export function BotHomeItem({ bot }: { bot: Bot }): React.JSX.Element | null {
  const t = useTranslate()
  const read = useBotItems(bot).read
  const offline = useBotHostOffline(bot.hostId)
  const activity = useBotActivityAuthorityRead(bot).read?.activity ?? NO_ACTIVITY
  const list = useBotItemsShownList(bot, read, BOT_ITEM_NO_FILTER, useNow(60_000), '')
  const walk = useBotItemWalk(list, botRefKey(bot))
  useBotItemOpenRequest(bot, (uid) => {
    if (uid) {
      walk.open(uid)
    } else {
      walk.close()
    }
  })
  usePublishShownBotItem(bot, walk.uid)
  const { uid } = walk
  if (!uid) {
    return null
  }
  return (
    <div data-bot-home-item="" className="absolute inset-0 z-40 flex flex-col bg-background">
      <div className="mx-auto flex min-h-0 w-full max-w-(--chat-content-max-width) flex-1 flex-col">
        <BotItemActivityContext value={activity}>
          <BotItemPane
            bot={bot}
            uid={uid}
            listed={read?.items.find((item) => item.uid === uid)}
            walk={walk}
            offline={offline}
            backLabel={t('bots.items.backToChat', 'Back to chat')}
            onBack={() => walk.close()}
          />
        </BotItemActivityContext>
      </div>
    </div>
  )
}
