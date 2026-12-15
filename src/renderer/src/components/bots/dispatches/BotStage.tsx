import { NativeChatSurface } from '../../native-chat/NativeChatSurface'
import { BotInlineDispatchesBar } from './BotInlineDispatchesBar'
import { BotComposerNeedsYouBar } from './BotComposerNeedsYouBar'
import { BotServerOutageCard } from '../BotServerOutageCard'
import { useBotForWorkspace } from '../bot-workspace'
import { NativeChatWorkerAutoCloseBanner } from '../../native-chat/worker-lifetime/NativeChatWorkerAutoCloseBanner'
import type { NativeChatStructuredViewProps } from '../../native-chat/native-chat-view-types'
import type { NativeChatHostOutage } from '../../native-chat/host-access/use-native-chat-host-outage'
import { ArrowLeft, PanelRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { openBotHomeTab } from '@/lib/bot-catalog'
import type { Bot } from '../../../../../shared/bot-types'
import { openBotHomePanelFromSidebar } from '../BotRow'
import {
  openBotDispatchItemDetail,
  setBotSubsessionReturnOrigin,
  useBotSubsessionReturnOrigin,
  useOwningBotForSubsession
} from './bot-dispatch-navigation'
import { BotDispatchContext, useBotDispatches } from './bot-dispatches-model'
import { BotErrorScope } from './BotErrorDisclosure'
export function BotStageSurface({
  bot,
  ...props
}: React.ComponentProps<typeof NativeChatSurface> & { bot: Bot | null }): React.JSX.Element {
  const surface = <NativeChatSurface {...props} />
  return bot ? <BotPageScope bot={bot}>{surface}</BotPageScope> : surface
}

export function BotPageScope({
  bot,
  children
}: {
  bot: Bot
  children: React.ReactNode
}): React.JSX.Element {
  const grouped = useBotDispatches(bot)
  return (
    <BotErrorScope value>
      <BotDispatchContext value={grouped}>{children}</BotDispatchContext>
    </BotErrorScope>
  )
}

export function BotSubsessionReturnBar({
  worktreeId
}: {
  worktreeId: string | null
}): React.JSX.Element | null {
  const t = useTranslate()
  const origin = useBotSubsessionReturnOrigin(worktreeId)
  const owningBot = useOwningBotForSubsession(worktreeId)

  if (!owningBot || !worktreeId) {
    return null
  }

  const handleReturn = (): void => {
    setBotSubsessionReturnOrigin(null)
    void openBotHomeTab(owningBot)
    openBotHomePanelFromSidebar(owningBot, () => {})
  }

  return (
    <div
      data-bot-subsession-return-bar=""
      className="mx-3 mt-12 mb-2 flex shrink-0 items-center gap-2 rounded-lg border border-border/60 bg-muted/60 px-2 py-1.5 text-xs"
    >
      <button
        type="button"
        data-bot-subsession-return-button=""
        onClick={handleReturn}
        className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium text-foreground transition-colors hover:bg-accent"
      >
        <ArrowLeft className="size-3.5 shrink-0" aria-hidden="true" />
        <span>
          {t('bots.dispatches.returnToBot', 'Back to {{name}} home chat', { name: owningBot.name })}
        </span>
      </button>
      <span className="min-w-0 flex-1 truncate border-l border-border pl-2 text-sm font-medium">
        {origin?.title ?? t('bots.dispatches.steerHint', 'Send a message to steer this session')}
      </span>
      {origin?.itemUid && (
        <Button
          variant="ghost"
          size="xs"
          onClick={() => {
            handleReturn()
            openBotDispatchItemDetail(owningBot, origin.itemUid ?? null)
          }}
        >
          {t('bots.dispatches.detail', 'Item details')}
          <PanelRight />
        </Button>
      )}
    </div>
  )
}

export function BotStageTopBanner({
  pageBot,
  worktreeId
}: {
  pageBot: Bot | null
  worktreeId: string | null
}): React.JSX.Element | null {
  return pageBot ? (
    <BotInlineDispatchesBar bot={pageBot} />
  ) : (
    <BotSubsessionReturnBar worktreeId={worktreeId} />
  )
}

export function BotStageDockSlot({
  pageBot,
  composerShown,
  botServerDown,
  hostOutage
}: {
  pageBot: Bot | null
  composerShown: boolean
  botServerDown: boolean
  hostOutage: NativeChatHostOutage | null
}): React.JSX.Element | null {
  return (
    <>
      {botServerDown && hostOutage ? (
        <BotServerOutageCard key={hostOutage.environmentId} outage={hostOutage} />
      ) : null}
      {composerShown && pageBot ? <BotComposerNeedsYouBar bot={pageBot} /> : null}
    </>
  )
}

export function useBotStageChrome(args: {
  pane: Omit<NativeChatStructuredViewProps, 'mode'>
  ownerWorktreeId: string | null | undefined
  hostOutage: NativeChatHostOutage | null
}) {
  const pageBot = useBotForWorkspace(args.ownerWorktreeId ?? null)
  const botServerDown =
    pageBot !== null && args.hostOutage !== null && args.hostOutage.kind !== 'stopped'
  return {
    botServerDown,
    topBanner: (
      <>
        <NativeChatWorkerAutoCloseBanner pane={args.pane} />
        <BotStageTopBanner pageBot={pageBot} worktreeId={args.ownerWorktreeId ?? null} />
      </>
    ),
    dockSlot: (composerShown: boolean) => (
      <BotStageDockSlot
        pageBot={pageBot}
        composerShown={composerShown}
        botServerDown={botServerDown}
        hostOutage={args.hostOutage}
      />
    ),
    pageBot
  }
}
