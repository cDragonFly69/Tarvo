import { useCallback, useMemo, useSyncExternalStore } from 'react'
import { botTarget } from '@/lib/bot-hosts'
import { openBotHomeTab } from '@/lib/bot-catalog'
import { openOrchestrationWorker } from '@/lib/open-orchestration-worker'
import { findWorktreeById } from '@/store/github/refresh/worktree-refresh'
import { useAppStore } from '@/store'
import { useBotDispatches } from './bot-dispatches-model'
import {
  openBotDispatchItemDetail,
  setBotSubsessionReturnOrigin,
  useBotSubsessionReturnOrigin,
  useOwningBotForSubsession
} from './bot-dispatch-navigation'
import { openBotHomePanelFromSidebar } from '../BotRow'
import { RetainedPaneHost } from '../../tab-group/retained-pane/RetainedPaneHost'
import { formatAgentTypeLabel } from '../../../../../shared/agent-status/presentation/agent-type-label'
import {
  formatWorkerElapsed,
  workerElapsedSeconds
} from '../../../../../shared/workers/worker-identity'
import { useWorkerIdentityView } from '../../worker-identity/use-worker-identity'
import type { Bot } from '../../../../../shared/bot-types'
import { BotSubsessionClosedPage } from './BotSubsessionClosedPage'
import { useSubsessionClosedUsage } from './subsession-closed-usage'
import {
  activeSubsessionTab,
  clearSubsessionReopened,
  findSubsessionDispatchEntry,
  formatSubsessionExecutorLabel,
  isSubsessionReopened,
  markSubsessionReopened,
  selectSubsessionActiveGroupId,
  selectSubsessionGroups,
  selectSubsessionSleptAt,
  selectSubsessionTabs,
  shortSubsessionCommitSha,
  subscribeSubsessionReopened,
  subsessionClosedKey,
  subsessionClosedOutcomeOfEntry,
  subsessionShowsClosedPage,
  subsessionWorkspaceLabel
} from './subsession-closed-model'

function BotSubsessionClosedOverlayForBot({
  bot,
  withoutLayout,
  worktreeId
}: {
  bot: Bot
  withoutLayout: boolean
  worktreeId: string
}): React.JSX.Element | null {
  const dispatches = useBotDispatches(bot)
  const tabs = useAppStore((state) => selectSubsessionTabs(state, worktreeId))
  const groups = useAppStore((state) => selectSubsessionGroups(state, worktreeId))
  const activeGroupId = useAppStore((state) => selectSubsessionActiveGroupId(state, worktreeId))
  const sleptAtByPaneKey = useAppStore((state) => selectSubsessionSleptAt(state))
  const worktree = useAppStore((state) => findWorktreeById(state, worktreeId))
  const origin = useBotSubsessionReturnOrigin(worktreeId)
  const activeTab = useMemo(
    () => activeSubsessionTab(tabs, groups, activeGroupId),
    [activeGroupId, groups, tabs]
  )
  const activeSessionId = activeTab?.contentType === 'agent-session' ? activeTab.entityId : null
  const entry = useMemo(
    () => findSubsessionDispatchEntry(dispatches, worktreeId, activeSessionId),
    [dispatches, worktreeId, activeSessionId]
  )
  const worker = entry?.worker?.worker ?? null
  const outcome = subsessionClosedOutcomeOfEntry(entry)
  const sessionId = worker?.chatSessionId ?? null
  const reopenedKey = subsessionClosedKey(worktreeId, entry?.dispatchId ?? entry?.id, sessionId)
  const reopened = useSyncExternalStore(
    subscribeSubsessionReopened,
    () => isSubsessionReopened(reopenedKey),
    () => isSubsessionReopened(reopenedKey)
  )
  const visible =
    (activeTab !== null || tabs.length === 0) &&
    subsessionShowsClosedPage({
      outcome,
      activeTab,
      sleptAtByPaneKey,
      reopened
    })
  const taskTitle =
    worker?.title?.trim() ||
    entry?.title?.trim() ||
    origin?.title?.trim() ||
    worktree?.displayName?.trim() ||
    worktree?.branch?.trim() ||
    bot.name
  const agent = worker?.agent ?? entry?.agentType ?? null
  const identity = useWorkerIdentityView({
    agent,
    routeProviderId: worker?.routeProviderId ?? entry?.routeProviderId ?? null,
    provider: entry?.providerLabel ?? null,
    model: worker?.model ?? entry?.model ?? null,
    effort: worker?.effort ?? entry?.effort ?? null,
    startedAt: worker?.startedAt ?? entry?.startedAt ?? null,
    settledAt: worker?.settledAt ?? entry?.settledAt ?? null,
    live: false,
    workspaceId: worktreeId,
    task: taskTitle
  })
  const target = botTarget(bot)
  const usage = useSubsessionClosedUsage(sessionId, target, visible)
  const executorLabel = formatSubsessionExecutorLabel({
    provider:
      identity.provider ?? (agent ? formatAgentTypeLabel(agent) : (entry?.providerLabel ?? null)),
    model: worker?.model ?? entry?.model ?? null,
    effort: worker?.effort ?? entry?.effort ?? null
  })
  const workspaceLabel = subsessionWorkspaceLabel(worktree, identity.workspace)
  const elapsedSeconds =
    identity.elapsedSeconds ??
    workerElapsedSeconds({
      startedAt: worker?.startedAt ?? entry?.startedAt ?? null,
      settledAt: worker?.settledAt ?? entry?.settledAt ?? entry?.updatedAt ?? null
    })
  const elapsedLabel = formatWorkerElapsed(elapsedSeconds) ?? null
  const commitSha = shortSubsessionCommitSha(worktree?.head)
  const handleReturn = useCallback(() => {
    setBotSubsessionReturnOrigin(null)
    void openBotHomeTab(bot)
    openBotHomePanelFromSidebar(bot, () => {})
  }, [bot])
  const itemUid = entry?.itemUid ?? origin?.itemUid ?? null
  const handleDetail = itemUid
    ? (): void => {
        handleReturn()
        openBotDispatchItemDetail(bot, itemUid)
      }
    : undefined
  const handleReopen = (): void => {
    // A slept chat tab stays in the layout; its status feed may keep the sleep mark until woken.
    if (activeTab) {
      markSubsessionReopened(reopenedKey)
    }
    openOrchestrationWorker(
      {
        dispatchId: entry?.dispatchId ?? entry?.id ?? '',
        title: taskTitle,
        worktreeId,
        chatSessionId: sessionId,
        host: worker?.host ?? 'local'
      },
      target
    )
  }
  const handleCloseTab = (): void => {
    clearSubsessionReopened(reopenedKey)
    if (activeTab) {
      useAppStore.getState().closeUnifiedTab(activeTab.id)
      if (tabs.length > 1) {
        return
      }
    }
    handleReturn()
  }
  if (!visible || !entry || !outcome) {
    return null
  }
  const page = (
    <BotSubsessionClosedPage
      bot={bot}
      origin={origin}
      outcome={outcome}
      taskTitle={taskTitle}
      executorLabel={executorLabel}
      workspaceLabel={workspaceLabel}
      elapsedLabel={elapsedLabel}
      commitSha={commitSha}
      usage={usage}
      onReturn={handleReturn}
      onReopen={handleReopen}
      onCloseTab={handleCloseTab}
      {...(handleDetail ? { onDetail: handleDetail } : {})}
    />
  )
  return activeGroupId && !withoutLayout ? (
    <RetainedPaneHost groupId={activeGroupId} isVisible data-bot-subsession-closed-host="">
      {page}
    </RetainedPaneHost>
  ) : (
    <div className="absolute inset-0">{page}</div>
  )
}

/** Covers a closed subsession's empty or slept chat pane body with its closed-state page. */
export function BotSubsessionClosedOverlay({
  worktreeId,
  withoutLayout = false,
  isWorktreeActive
}: {
  worktreeId: string
  withoutLayout?: boolean
  isWorktreeActive: boolean
}): React.JSX.Element | null {
  if (!isWorktreeActive) {
    return null
  }
  return <BotSubsessionClosedOverlayContent worktreeId={worktreeId} withoutLayout={withoutLayout} />
}

function BotSubsessionClosedOverlayContent({
  withoutLayout,
  worktreeId
}: {
  withoutLayout: boolean
  worktreeId: string
}): React.JSX.Element | null {
  const bot = useOwningBotForSubsession(worktreeId)
  if (!bot) {
    return null
  }
  return (
    <BotSubsessionClosedOverlayForBot
      bot={bot}
      worktreeId={worktreeId}
      withoutLayout={withoutLayout}
    />
  )
}
