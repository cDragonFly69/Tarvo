import { Fragment } from 'react'
import { MessageSquarePlus, SquareSplitVertical } from 'lucide-react'
import { ShortcutKeyCombo } from '@/components/ui/ShortcutKeyCombo'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { useShortcutKeyComboDetails } from '@/lib/keyboard/useShortcutLabel'
import { agentForksConversations } from '../../../../../../shared/agent-launch/startup/agent-resume-argv'
import type { NativeChatTabSession } from '../../../tab-bar/session-actions/tab-session-history-switch'
import { useDocumentDarkTheme } from '@/hooks/theme/use-document-dark-theme'
import { useStructuredChatPaneActions } from './use-structured-chat-pane-actions'
import { NativeChatResumeInCliButton } from './NativeChatResumeInCliButton'
import { NativeChatWorkspaceBarContent } from './NativeChatWorkspaceBarContent'
import { useWorkspaceBarSlots } from '../../../tab-bar/workspace-bar/workspace-bar-pane-content'
import { useBotForWorkspace } from '../../../bots/bot-workspace'
import { BotHomeBanner } from '../../../bots/home-chat/BotHomeBanner'
import { BotDispatchesTriggerButton } from '../../../bots/dispatches/BotDispatchesDrawer'
import { BotSubsessionUnifiedHeader } from '../../../bots/dispatches/BotSubsessionUnifiedHeader'
import { isHostedBotChatTab } from '../../../../../../shared/bots/bot-home-tab'
import { useBotHomeRuleApplies } from '@/lib/bot-host-status'
import { NativeChatSettingsButton } from '../../appearance/NativeChatSettingsButton'
import { NativeChatEnvironmentButton } from '@/components/agent-environment/AgentEnvironmentButton'
import type { Bot } from '../../../../../../shared/bot-types'
import type { NativeChatStructuredViewProps } from '../../native-chat-view-types'
import type { NativeChatHandOff } from './use-native-chat-hand-off'

const HEADER_STYLE: React.CSSProperties & Record<'--tavro-pane-title-bg', string> = {
  '--tavro-pane-title-bg': 'var(--chat-canvas)'
}

export type NativeChatHeaderHandOff = { open: () => void; disabled: boolean }

export type NativeChatPaneHeaderSubsession = {
  bot: Bot
  target: NativeChatStructuredViewProps['target']
}

export function useBotHomeChatForPane(
  worktreeId: string | null,
  tabId: string,
  sessionId: string
): { bot: Bot | null; homeBot: Bot | null } {
  const tabHostId = useAppStore((state) =>
    worktreeId
      ? state.unifiedTabsByWorktree[worktreeId]?.find((entry) => entry.id === tabId)
          ?.executionHostId
      : undefined
  )
  const bot = useBotForWorkspace(worktreeId, tabHostId)
  const homeRule = useBotHomeRuleApplies(bot)
  const hostedChat = useAppStore((state) => {
    if (!worktreeId) {
      return false
    }
    const tab = state.unifiedTabsByWorktree[worktreeId]?.find((entry) => entry.id === tabId)
    return Boolean(
      state.workspaceSessionReady &&
      tab &&
      tab.entityId === sessionId &&
      isHostedBotChatTab(tab, bot)
    )
  })
  const homeBot = hostedChat && homeRule && bot?.chatSessionId === sessionId ? bot : null
  return { bot, homeBot }
}

type NativeChatPaneHeaderProps = {
  tabId: string
  worktreeId: string
  groupId: string
  nativeChat: NativeChatTabSession
  focused: boolean
  colorScheme: React.CSSProperties['colorScheme']
  handOff?: NativeChatHeaderHandOff
  subsession?: NativeChatPaneHeaderSubsession
  isVisible?: boolean
}

export function NativeChatPaneHeader(props: NativeChatPaneHeaderProps): React.JSX.Element {
  const { tabId, worktreeId, groupId, nativeChat, handOff, subsession, isVisible = true } = props
  const { bot, homeBot } = useBotHomeChatForPane(worktreeId, tabId, nativeChat.sessionId)
  const inBar = useWorkspaceBarSlots(groupId).status !== undefined
  return inBar ? (
    <NativeChatWorkspaceBarContent
      tabId={tabId}
      worktreeId={worktreeId}
      groupId={groupId}
      nativeChat={nativeChat}
      handOff={handOff}
      subsession={subsession}
      isVisible={isVisible}
      homeBot={homeBot}
      onBotPage={bot !== null}
    />
  ) : (
    <NativeChatPaneTitleBar {...props} bot={bot} homeBot={homeBot} />
  )
}

function NativeChatPaneTitleBar({
  tabId,
  worktreeId,
  groupId,
  nativeChat,
  focused,
  colorScheme,
  handOff,
  subsession,
  isVisible = true,
  bot,
  homeBot
}: NativeChatPaneHeaderProps & { bot: Bot | null; homeBot: Bot | null }): React.JSX.Element {
  const t = useTranslate()
  const actions = useStructuredChatPaneActions(tabId, worktreeId, groupId)
  // A bot's chats stay native chats.
  const onBotPage = bot !== null
  const documentDark = useDocumentDarkTheme()
  const light = colorScheme ? colorScheme === 'light' : !documentDark
  const split = t('components.native-chat.splitRight', 'Split Right')
  const splitShortcutCombos = useShortcutKeyComboDetails('terminal.splitRight')
  const handOffLabel = t(
    'components.agentSessionContinuation.handOffToAnotherAgent',
    'Hand off to agent'
  )
  const paneActions = (
    <>
      {homeBot ? <BotDispatchesTriggerButton bot={homeBot} /> : null}
      {handOff && focused ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="chat-tool-inset"
              size="icon-sm"
              aria-label={handOffLabel}
              disabled={handOff.disabled}
              onClick={(event) => {
                event.stopPropagation()
                handOff.open()
              }}
            >
              <MessageSquarePlus className="size-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom" sideOffset={4}>
            {handOffLabel}
          </TooltipContent>
        </Tooltip>
      ) : null}
      {!onBotPage && nativeChat.agent && agentForksConversations(nativeChat.agent) ? (
        <NativeChatResumeInCliButton
          tabId={tabId}
          worktreeId={worktreeId}
          nativeChat={nativeChat}
        />
      ) : null}
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="chat-tool-inset"
            size="icon-sm"
            aria-label={split}
            data-contextual-tour-target={focused ? 'chat-pane-split-target' : undefined}
            onClick={(event) => {
              event.stopPropagation()
              actions.onSplitRight()
            }}
          >
            <SquareSplitVertical className="size-4" />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="bottom" sideOffset={4}>
          <span className="inline-flex items-center gap-1.5">
            <span>
              {split}
              {splitShortcutCombos.length > 0 ? ': ' : null}
            </span>
            {splitShortcutCombos.map((shortcut, index) => (
              <Fragment key={JSON.stringify([shortcut.keys, shortcut.doubleTap])}>
                {index > 0 ? <span>{', '}</span> : null}
                <ShortcutKeyCombo
                  keys={shortcut.keys}
                  doubleTap={shortcut.doubleTap}
                  className="gap-0.5"
                  keyCapClassName="min-w-0 border-background/30 bg-background/10 px-1 py-0 text-3xs text-background shadow-none"
                  separatorClassName="mx-0 text-3xs text-background/70"
                />
              </Fragment>
            ))}
          </span>
        </TooltipContent>
      </Tooltip>
      <NativeChatEnvironmentButton
        tabId={tabId}
        worktreeId={worktreeId}
        sessionId={nativeChat.sessionId}
        agent={nativeChat.agent}
      />
      <NativeChatSettingsButton />
    </>
  )
  if (subsession) {
    return (
      <BotSubsessionUnifiedHeader
        bot={subsession.bot}
        worktreeId={worktreeId}
        pane={{
          tabId,
          sessionId: nativeChat.sessionId,
          target: subsession.target,
          isVisible
        }}
        actions={paneActions}
      />
    )
  }
  return (
    <div
      className="pane-title-bar z-20"
      data-chromeless=""
      data-active-pane={focused ? '' : undefined}
      data-pane-title-surface={light ? 'light' : 'dark'}
      style={HEADER_STYLE}
    >
      {homeBot ? <BotHomeBanner bot={homeBot} /> : null}
      <div className="pane-title-actions ml-auto flex shrink-0 items-center gap-0.5 rounded-full border border-border/60 bg-floating-surface/80 px-1 py-0.5 opacity-25 shadow-xs backdrop-blur-md transition-opacity duration-200 hover:opacity-100 focus-within:opacity-100">
        {paneActions}
      </div>
    </div>
  )
}

export function nativeChatPaneHeader(
  view: Pick<
    NativeChatStructuredViewProps,
    | 'tabId'
    | 'groupId'
    | 'sessionId'
    | 'agent'
    | 'isVisible'
    | 'isFocusedGroup'
    | 'contextMenuActions'
  >,
  worktreeId: string | null,
  colorScheme: React.CSSProperties['colorScheme'],
  handOff?: NativeChatHandOff,
  subsession?: NativeChatPaneHeaderSubsession
): React.JSX.Element | null {
  return view.isVisible && worktreeId && view.groupId && !view.contextMenuActions ? (
    <NativeChatPaneHeader
      tabId={view.tabId}
      worktreeId={worktreeId}
      groupId={view.groupId}
      nativeChat={{ sessionId: view.sessionId, agent: view.agent }}
      focused={view.isFocusedGroup}
      colorScheme={colorScheme}
      subsession={subsession}
      isVisible={view.isVisible}
      handOff={
        handOff?.available
          ? { open: handOff.open, disabled: handOff.preparing || handOff.dialog !== null }
          : undefined
      }
    />
  ) : null
}
