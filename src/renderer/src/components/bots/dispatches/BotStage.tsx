import { NativeChatSurface } from '../../native-chat/NativeChatSurface'
import { WorkerQuotaSwitchDock } from '../WorkerQuotaSwitchDock'
import { BotInlineDispatchesBar } from './BotInlineDispatchesBar'
import { BotComposerNeedsYouBar } from './BotComposerNeedsYouBar'
import { BotServerOutageCard } from '../BotServerOutageCard'
import { useBotForWorkspace } from '../bot-workspace'
import { NativeChatWorkerAutoCloseBanner } from '../../native-chat/worker-lifetime/NativeChatWorkerAutoCloseBanner'
import type { NativeChatStructuredViewProps } from '../../native-chat/native-chat-view-types'
import type { NativeChatHostOutage } from '../../native-chat/host-access/use-native-chat-host-outage'
import type { Bot } from '../../../../../shared/bot-types'
import { useOwningBotForSubsession } from './bot-dispatch-navigation'
import { BotDispatchContext, useBotDispatches } from './bot-dispatches-model'
import { BotHomeItem } from '../items/BotHomeItem'
import { BotErrorScope } from './BotErrorDisclosure'
export function BotStageSurface({
  bot,
  isHome,
  ...props
}: React.ComponentProps<typeof NativeChatSurface> & {
  bot: Bot | null
  /** The bot's own chat, which also shows its items. */
  isHome: boolean
}): React.JSX.Element {
  if (!bot) {
    return <NativeChatSurface {...props} />
  }
  const { children, ...surface } = props
  return (
    <BotPageScope bot={bot}>
      <NativeChatSurface {...surface}>
        {children}
        {isHome ? <BotHomeItem bot={bot} /> : null}
      </NativeChatSurface>
    </BotPageScope>
  )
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

export function BotStageTopBanner({ pageBot }: { pageBot: Bot | null }): React.JSX.Element | null {
  return pageBot ? <BotInlineDispatchesBar bot={pageBot} /> : null
}

/** A subsession's unified header owns its lifecycle pill and return action, so no separate bars mount there. */
export function BotStageTopChrome({
  subsessionBot,
  pageBot,
  pane
}: {
  subsessionBot: Bot | null
  pageBot: Bot | null
  pane: Pick<NativeChatStructuredViewProps, 'tabId' | 'sessionId' | 'target' | 'isVisible'>
}): React.JSX.Element | null {
  if (subsessionBot) {
    return null
  }
  return (
    <>
      <NativeChatWorkerAutoCloseBanner pane={pane} />
      <BotStageTopBanner pageBot={pageBot} />
    </>
  )
}

export function BotStageDockSlot({
  pageBot,
  subsessionBot,
  sessionId,
  composerShown,
  botServerDown,
  hostOutage
}: {
  pageBot: Bot | null
  subsessionBot: Bot | null
  sessionId: string | null
  composerShown: boolean
  botServerDown: boolean
  hostOutage: NativeChatHostOutage | null
}): React.JSX.Element | null {
  const quotaBot = subsessionBot ?? pageBot
  return (
    <>
      {botServerDown && hostOutage ? (
        <BotServerOutageCard key={hostOutage.environmentId} outage={hostOutage} />
      ) : null}
      {composerShown && quotaBot ? (
        <WorkerQuotaSwitchDock bot={quotaBot} sessionId={sessionId} />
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
  const owningBot = useOwningBotForSubsession(args.ownerWorktreeId ?? null)
  const subsessionBot = pageBot === null ? owningBot : null
  const botServerDown =
    pageBot !== null && args.hostOutage !== null && args.hostOutage.kind !== 'stopped'
  return {
    botServerDown,
    subsessionBot,
    surface: { bot: pageBot, isHome: pageBot?.chatSessionId === args.pane.sessionId },
    topBanner: (
      <BotStageTopChrome
        subsessionBot={subsessionBot}
        pageBot={pageBot}
        pane={{
          tabId: args.pane.tabId,
          sessionId: args.pane.sessionId,
          target: args.pane.target,
          isVisible: args.pane.isVisible
        }}
      />
    ),
    dockSlot: (composerShown: boolean) => (
      <BotStageDockSlot
        pageBot={pageBot}
        subsessionBot={subsessionBot}
        sessionId={args.pane.sessionId}
        composerShown={composerShown}
        botServerDown={botServerDown}
        hostOutage={args.hostOutage}
      />
    ),
    pageBot
  }
}
