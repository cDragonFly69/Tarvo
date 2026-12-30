import { createPortal } from 'react-dom'
import { ChevronLeft, MessageSquarePlus, PanelRight, SquareSplitVertical } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import type { Bot } from '../../../../../../shared/bot-types'
import { useNativeChatEnvironmentCheck } from '@/components/agent-environment/AgentEnvironmentButton'
import { agentForksConversations } from '../../../../../../shared/agent-launch/startup/agent-resume-argv'
import type { NativeChatTabSession } from '../../../tab-bar/session-actions/tab-session-history-switch'
import {
  usePublishWorkspaceBarActions,
  useWorkspaceBarSlots,
  type WorkspaceBarAction
} from '../../../tab-bar/workspace-bar/workspace-bar-pane-content'
import { WorkerHandoverBanner } from '../../../bots/WorkerHandoverBanner'
import { BotDispatchesTriggerButton } from '../../../bots/dispatches/BotDispatchesDrawer'
import {
  SubsessionLifecyclePill,
  useBotSubsessionHeader
} from '../../../bots/dispatches/BotSubsessionUnifiedHeader'
import { useNativeChatResumeInCli } from './NativeChatResumeInCliButton'
import { useStructuredChatPaneActions } from './use-structured-chat-pane-actions'
import type {
  NativeChatHeaderHandOff,
  NativeChatPaneHeaderSubsession
} from './NativeChatPaneHeader'

type ChatBarContentProps = {
  tabId: string
  worktreeId: string
  groupId: string
  nativeChat: NativeChatTabSession
  handOff?: NativeChatHeaderHandOff
  /** Set on a bot's own chat, whose tasks the bar counts. */
  homeBot: Bot | null
  onBotPage: boolean
}

function ChatBarContent({
  tabId,
  worktreeId,
  groupId,
  nativeChat,
  handOff,
  homeBot,
  onBotPage,
  extraAction = null
}: ChatBarContentProps & { extraAction?: WorkspaceBarAction | null }): React.JSX.Element {
  const t = useTranslate()
  const { status } = useWorkspaceBarSlots(groupId)
  const { onSplitRight } = useStructuredChatPaneActions(tabId, worktreeId, groupId)
  const resume = useNativeChatResumeInCli({ tabId, worktreeId, nativeChat })
  const environment = useNativeChatEnvironmentCheck({
    tabId,
    worktreeId,
    sessionId: nativeChat.sessionId,
    agent: nativeChat.agent
  })
  const canResume = !onBotPage && nativeChat.agent && agentForksConversations(nativeChat.agent)
  usePublishWorkspaceBarActions(groupId, [
    ...(extraAction ? [extraAction] : []),
    ...(handOff
      ? [
          {
            id: 'hand-off',
            label: t(
              'components.agentSessionContinuation.handOffToAnotherAgent',
              'Hand off to agent'
            ),
            Icon: MessageSquarePlus,
            disabled: handOff.disabled,
            run: handOff.open
          }
        ]
      : []),
    ...(canResume && resume ? [resume] : []),
    {
      id: 'split-right',
      label: t('components.native-chat.splitRight', 'Split Right'),
      Icon: SquareSplitVertical,
      run: onSplitRight
    },
    ...(environment.action ? [environment.action] : [])
  ])
  return (
    <>
      {homeBot && status
        ? createPortal(<BotDispatchesTriggerButton bot={homeBot} />, status)
        : null}
      {environment.sheet}
    </>
  )
}

function SubsessionBarContent({
  subsession,
  isVisible,
  ...chat
}: ChatBarContentProps & {
  subsession: NativeChatPaneHeaderSubsession
  isVisible: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const { crumb, status } = useWorkspaceBarSlots(chat.groupId)
  const { bot, target } = subsession
  const header = useBotSubsessionHeader({
    bot,
    worktreeId: chat.worktreeId,
    pane: { tabId: chat.tabId, sessionId: chat.nativeChat.sessionId, target, isVisible }
  })
  const back = t('bots.dispatches.returnToBot', 'Back to {{name}} home chat', { name: bot.name })
  return (
    <>
      <ChatBarContent
        {...chat}
        extraAction={
          header.onDetail
            ? {
                id: 'item-detail',
                label: t('bots.dispatches.detail', 'Item details'),
                Icon: PanelRight,
                run: header.onDetail
              }
            : null
        }
      />
      {crumb
        ? createPortal(
            <>
              <button
                type="button"
                data-bot-subsession-return-button=""
                aria-label={back}
                title={back}
                onClick={header.onReturn}
                className="ml-1 inline-flex h-7 min-w-0 max-w-40 items-center gap-0.5 rounded-md pr-1.5 pl-0.5 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <ChevronLeft className="size-4 shrink-0" aria-hidden />
                <span className="truncate">{bot.name}</span>
              </button>
              <span aria-hidden className="text-sm text-muted-foreground/50">
                /
              </span>
            </>,
            crumb
          )
        : null}
      {header.state && status
        ? createPortal(
            <SubsessionLifecyclePill
              state={header.state}
              nowMs={header.nowMs}
              environmentId={header.environmentId}
              onKeepOpen={header.onKeepOpen}
            />,
            status
          )
        : null}
      {header.handover ? (
        <div
          data-bot-subsession-handover=""
          className="shrink-0 border-b border-subsession-header-border bg-subsession-header-background px-3 py-1.5"
        >
          <WorkerHandoverBanner handover={header.handover} onOpen={header.onOpenHandover} />
        </div>
      ) : null}
    </>
  )
}

/** A chat's header in the compact top bar: its controls join the group's bar, so it needs no row. */
export function NativeChatWorkspaceBarContent({
  subsession,
  isVisible,
  ...chat
}: ChatBarContentProps & {
  subsession?: NativeChatPaneHeaderSubsession
  isVisible: boolean
}): React.JSX.Element {
  return subsession ? (
    <SubsessionBarContent {...chat} subsession={subsession} isVisible={isVisible} />
  ) : (
    <ChatBarContent {...chat} />
  )
}
