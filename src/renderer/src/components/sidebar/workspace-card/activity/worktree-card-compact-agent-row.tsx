import React, { useCallback, useEffect, useRef } from 'react'
import { DashboardAgentChildDisclosure } from '@/components/dashboard/rows/DashboardAgentChildDisclosure'
import { AGENT_ROW_TITLE_BESIDE_MODEL_CHIP } from '@/components/dashboard/rows/agent-row-title-floor'
import {
  AgentStateDot,
  agentStateLabel,
  type AgentDotState
} from '@/components/agent/status/AgentStateDot'
import { AgentChildRowContent } from '@/components/agent/status/AgentChildRowContent'
import type { DashboardAgentRow as DashboardAgentRowData } from '@/components/dashboard/rows/dashboard-agent-row'
import { formatAgentTypeLabel } from '../../../../../../shared/agent-status/presentation/agent-type-label'
import { sanitizeSidebarSessionTitle } from '../../../../../../shared/agent-status/presentation/sanitize-sidebar-session-title'
import {
  CompactAgentBranchSubtitle,
  CompactAgentBrandAvatar,
  CompactAgentStatusPill
} from './CompactAgentBrandAvatar'
import { resolveCompactAgentStatusPresentation } from './compact-agent-status-presentation'
import {
  CompactAgentBotBadge,
  CompactAgentRowHoverSlot,
  type CompactAgentSessionMeta
} from './CompactAgentRowQuickActions'
import { cn } from '@/lib/class-names'
import { viewClaudeAgentFromRow } from '@/lib/agent-session/navigation/claude-agent-row-view'
import { useClaudeAgentRowView } from '@/components/dashboard/rows/use-claude-agent-row-view'
import { useAgentSendTargetRow } from '@/components/dashboard/rows/use-agent-send-target-row'
import './worktree-card-agent-summary'
import { agentRowDisplayDotState as getAgentDotState } from '../../../../../../shared/agent-row-dot-state'
import { getAgentRowPrimaryText } from '../../../../../../shared/agent-status/presentation/agent-row-primary-text'
import { useAgentRowConversationNaming } from '@/components/dashboard/rows/use-agent-row-conversation-name'
import { ForkMarkedName } from '@/components/native-chat/fork/ForkMarkedName'
import { forkMarkedNameText } from '@/components/native-chat/fork/fork-marked-name-text'
import { lastEnteredDoneAt } from '@/components/dashboard/rows/agent-finished-timestamp'
import CacheTimer, { usePromptCacheCountdownForPane } from './CacheTimer'
import { formatShortTimeAgo } from '@/lib/time-format/short-time-ago'
import { translate } from '@/i18n/i18n'
import { compactAgentStatusLine } from '../../../../../../shared/agent-status/presentation/agent-compact-status'
import { getCompactAgentLineOrder } from './worktree-card-compact-agent-line-order'
import type { ProgramStatusPresentation } from '../../../../../../shared/program-status/presentation'
import { resolveRowProgramStatus } from '@/lib/program-status/agent-row-presentation'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { useCompactAgentDraftState } from './use-compact-agent-draft-state'
import { SidebarSoftFadeText } from '@/components/sidebar/SidebarSoftFadeText'

function getCompactAgentPrimary(
  agent: DashboardAgentRowData,
  conversationName: string | null,
  workspaceTitle?: string | null
): string {
  const cleanName = sanitizeSidebarSessionTitle(conversationName)
  const cleanPrompt = sanitizeSidebarSessionTitle(getAgentRowPrimaryText(agent.entry))
  const cleanWorkspace = sanitizeSidebarSessionTitle(workspaceTitle)
  return cleanName || cleanPrompt || cleanWorkspace || agentStateLabel(getAgentDotState(agent))
}

/** What the agent itself reported, or null when it has said nothing yet. */
export function getCompactAgentStatus(
  agent: DashboardAgentRowData,
  now: number,
  lastAssistantMessageOverride?: string,
  presentation: ProgramStatusPresentation = resolveRowProgramStatus(agent).presentation,
  t?: Translate
): string | null {
  const tr = t ?? translate
  return compactAgentStatusLine({
    entry: agent.entry,
    state: agent.state,
    presentation,
    now,
    labels: {
      stopping: tr('components.native-chat.status.stopping', 'Stopping…'),
      monitoring: agentStateLabel('monitoring', tr)
    },
    ...(lastAssistantMessageOverride !== undefined
      ? { lastAssistantMessage: lastAssistantMessageOverride }
      : {})
  })
}

export function getCompactAgentSecondary(
  agent: DashboardAgentRowData,
  now: number,
  lastAssistantMessageOverride?: string,
  presentation: ProgramStatusPresentation = resolveRowProgramStatus(agent).presentation,
  t?: Translate
): string {
  const status = getCompactAgentStatus(agent, now, lastAssistantMessageOverride, presentation, t)
  if (status) {
    return status
  }
  // Why: child rows without descriptions use their role as primary text; repeating its formatted label adds no information.
  if (agent.rowSource === 'subagent' && agent.entry.prompt?.trim() === agent.agentType.trim()) {
    return ''
  }
  return formatAgentTypeLabel(agent.agentType)
}

/** When the row's short age counts from: when it finished, else when it started. */
export function getCompactAgentTimestamp(agent: DashboardAgentRowData): number | null {
  const doneAt = lastEnteredDoneAt(agent)
  if (doneAt !== null) {
    return doneAt
  }
  const startedAt = agent.startedAt > 0 ? agent.startedAt : agent.entry.stateStartedAt
  return startedAt > 0 ? startedAt : null
}

function getCompactAgentTime(agent: DashboardAgentRowData, now: number): string | null {
  const at = getCompactAgentTimestamp(agent)
  return at === null ? null : formatShortTimeAgo(at, now)
}

type CompactAgentRowProps = {
  showModel?: boolean
  agent: DashboardAgentRowData
  now: number
  parentConversationDescription?: string
  onActivate: (tabId: string, paneKey: string) => void
  // Send-target mode temporarily turns compact rows into the picker, matching full agent rows.
  sendTargetStatus?: 'eligible' | 'disabled' | 'sending'
  sendTargetDisabledReason?: string
  onSendTargetClick?: (paneKey: string) => void
  childAgentCount?: number
  childAgentsExpanded?: boolean
  // Shown beside the collapsed count so hidden sub-agent work stays visible.
  collapsedChildAgentsState?: AgentDotState
  onToggleChildAgents?: () => void
  isFocusedPane?: boolean
  hideIdentityIcon?: boolean
  cacheTimerActive?: boolean
  isUnvisited?: boolean
  sessionList?: boolean
  sessionMeta?: CompactAgentSessionMeta
}

export const CompactAgentRow = React.memo(function CompactAgentRow({
  agent,
  showModel = true,
  now,
  parentConversationDescription,
  onActivate,
  sendTargetStatus,
  sendTargetDisabledReason,
  onSendTargetClick,
  childAgentCount,
  childAgentsExpanded = false,
  collapsedChildAgentsState,
  onToggleChildAgents,
  isFocusedPane = false,
  hideIdentityIcon = false,
  cacheTimerActive = true,
  isUnvisited = false,
  sessionList = false,
  sessionMeta
}: CompactAgentRowProps) {
  const t = useTranslate()
  const view = useClaudeAgentRowView(agent)
  const highlighted =
    (view ? view.current && view.focused : isFocusedPane) || Boolean(sessionMeta?.isActiveWorktree)
  const hasChildDisclosure =
    typeof childAgentCount === 'number' &&
    childAgentCount > 0 &&
    typeof onToggleChildAgents === 'function'
  // Child agentType contains its name, not a provider; nesting conveys identity without a misleading letter icon.
  const hideIcon = hideIdentityIcon || agent.rowSource === 'subagent'
  const { presentation, dotStateOverride } = resolveRowProgramStatus(agent)
  const dotState = dotStateOverride ?? getAgentDotState(agent)
  const { name: conversationName, forked } = useAgentRowConversationNaming(agent)
  const primary = getCompactAgentPrimary(agent, conversationName, sessionMeta?.workspaceTitle)
  const forkNamed = forked && conversationName !== null
  const isLineageChild = agent.lineage?.depth === 1
  // Hold assistant text per positive turn clock; commit in an effect so discarded renders cannot cache messages.
  const turn = agent.entry.stateStartedAt
  const currentMessage = agent.entry.lastAssistantMessage?.trim() ?? ''
  const turnHoldable = agent.state === 'working' && turn > 0
  const heldMessageRef = useRef<{ turn: number; message: string } | null>(null)
  useEffect(() => {
    if (turnHoldable && currentMessage) {
      heldMessageRef.current = { turn, message: currentMessage }
    } else if (!turnHoldable) {
      heldMessageRef.current = null
    }
  }, [turnHoldable, turn, currentMessage])
  const held = heldMessageRef.current
  const stableMessage =
    turnHoldable && !currentMessage && held?.turn === turn ? held.message : undefined
  const statusLine = getCompactAgentStatus(agent, now, stableMessage, presentation, t)
  // Left avatar already carries the provider icon; never append "- Codex" / "- Claude" after the title.
  const secondary = statusLine ?? ''
  const { leadingText, trailingText } = getCompactAgentLineOrder(agent, primary, secondary, t)
  const shownText = (text: string): string =>
    forkNamed && text === primary ? forkMarkedNameText(t, text) : text
  const shownNode = (text: string): React.ReactNode =>
    forkNamed && text === primary ? <ForkMarkedName name={text} /> : text
  const rowTitle = `${shownText(leadingText)}${trailingText ? ` - ${shownText(trailingText)}` : ''}`
  const model = agent.entry.model?.trim() ?? ''
  const shortTime = getCompactAgentTime(agent, now)
  const cacheTimer = usePromptCacheCountdownForPane(agent.paneKey, cacheTimerActive)
  const branchSubtitle = sessionMeta?.branchSubtitle?.trim() || null
  const reviewReady = Boolean(sessionMeta?.isChildWorktree && dotState === 'done')
  const hasQuickActions = Boolean(
    sessionMeta &&
    (sessionMeta.onTogglePin || sessionMeta.onJoinCollaborator || sessionMeta.onCreateChildWorktree)
  )
  const hoverTooltip = sendTargetDisabledReason
    ? undefined
    : [rowTitle, branchSubtitle ? `⎇ ${branchSubtitle}` : null, model || null]
        .filter(Boolean)
        .join('\n')
  const handleActivate = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation()
      onActivate(agent.tab.id, agent.activationPaneKey ?? agent.paneKey)
      void viewClaudeAgentFromRow(agent)
    },
    [agent, onActivate]
  )
  const sendTargetRow = useAgentSendTargetRow(agent.paneKey, sendTargetStatus, onSendTargetClick)
  const statusPresentation = resolveCompactAgentStatusPresentation(dotState, {
    unread: isUnvisited,
    reviewReady
  })
  const draft = useCompactAgentDraftState(agent.tab.worktreeId, agent.paneKey, highlighted)
  const statusTag = (
    <CompactAgentStatusPill
      state={dotState}
      unread={isUnvisited}
      reviewReady={reviewReady}
      {...draft}
      shortTime={shortTime}
      highlighted={highlighted}
      statusDetail={statusLine}
    />
  )
  const isLive = statusPresentation.kind === 'working' || statusPresentation.kind === 'monitoring'
  const leadClassName = statusPresentation.boldTitle
    ? 'font-semibold text-foreground'
    : isLive
      ? 'font-medium text-foreground'
      : highlighted
        ? 'font-semibold text-foreground'
        : draft.hasDraft
          ? 'font-normal text-foreground/90'
          : 'font-normal text-worktree-sidebar-foreground/80'
  const modelChip =
    !sessionList && showModel && model ? (
      <span
        className={cn(
          'min-w-0 max-w-24 wrap-anywhere whitespace-normal font-mono text-xs',
          highlighted ? 'text-foreground/70' : 'text-muted-foreground/70'
        )}
        title={model}
      >
        {model}
      </span>
    ) : null
  const showTrailingStatus =
    !sessionList &&
    Boolean(trailingText) &&
    !branchSubtitle &&
    (dotState === 'working' ||
      dotState === 'monitoring' ||
      dotState === 'waiting' ||
      dotState === 'blocked')
  const line = (
    <SidebarSoftFadeText
      contentKey={`${rowTitle}:${showTrailingStatus ? '1' : '0'}`}
      className={cn('min-w-0 flex-1', modelChip && AGENT_ROW_TITLE_BESIDE_MODEL_CHIP)}
      title={hoverTooltip}
      data-compact-agent-title=""
      onDoubleClick={
        sessionMeta?.onStartRename
          ? (event) => {
              event.stopPropagation()
              sessionMeta.onStartRename?.()
            }
          : undefined
      }
    >
      <span className={leadClassName}>{shownNode(leadingText)}</span>
      {showTrailingStatus && (
        <span className={highlighted ? 'text-foreground/70' : 'text-muted-foreground/65'}>
          {' '}
          - {shownNode(trailingText)}
        </span>
      )}
    </SidebarSoftFadeText>
  )

  const trailingSlot = hasChildDisclosure ? (
    <DashboardAgentChildDisclosure
      childAgentCount={childAgentCount}
      childAgentsExpanded={childAgentsExpanded}
      onToggleChildAgents={onToggleChildAgents}
      timestamp={statusTag}
    />
  ) : hasQuickActions && sessionMeta ? (
    <CompactAgentRowHoverSlot meta={sessionMeta} restingSlot={statusTag} />
  ) : (
    statusTag
  )

  const rowBody = (
    <>
      {agent.childRow ? (
        <>
          {/* Share chat-strip child content so both surfaces report the same state. */}
          <AgentChildRowContent
            row={agent.childRow}
            now={now}
            leadClassName={leadClassName}
            trailClassName={highlighted ? 'text-foreground/70' : 'text-muted-foreground/65'}
            separator=" - "
            dotTitle={sendTargetDisabledReason ? null : undefined}
            tooltipSide="right"
            lineTitle={!sendTargetDisabledReason}
            lineClassName={modelChip ? AGENT_ROW_TITLE_BESIDE_MODEL_CHIP : undefined}
            softFade
          />
          {modelChip}
          {trailingSlot}
        </>
      ) : (
        <>
          {hideIcon ? (
            <AgentStateDot
              state={dotState}
              size="sm"
              title={sendTargetDisabledReason ? null : undefined}
              tooltipSide="right"
              progress={presentation.progress}
              unread={isUnvisited}
            />
          ) : (
            <span className={branchSubtitle ? 'pt-0.5' : undefined}>
              <CompactAgentBrandAvatar
                agentType={agent.agentType}
                state={dotState}
                unread={isUnvisited}
                reviewReady={reviewReady}
              />
            </span>
          )}
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="flex min-w-0 items-center gap-1.5">
              {line}
              {sessionMeta?.bot ? <CompactAgentBotBadge bot={sessionMeta.bot} /> : null}
              {modelChip}
              {hasChildDisclosure && !childAgentsExpanded && (
                <span className="inline-flex shrink-0 items-center gap-0.5 text-[10px] text-muted-foreground tabular-nums">
                  {collapsedChildAgentsState && (
                    <AgentStateDot
                      state={collapsedChildAgentsState}
                      size="sm"
                      tooltipSide="right"
                    />
                  )}
                  +{childAgentCount}
                </span>
              )}
              {cacheTimer && (
                <CacheTimer startedAt={cacheTimer.startedAt} ttlMs={cacheTimer.ttlMs} />
              )}
              {trailingSlot}
            </span>
            {branchSubtitle ? (
              <CompactAgentBranchSubtitle
                branch={branchSubtitle}
                isChildWorktree={sessionMeta?.isChildWorktree}
              />
            ) : null}
          </span>
        </>
      )}
    </>
  )

  return (
    <div
      draggable={false}
      className={cn(
        'compact-agent-row agent-disclosure-row group/compact-agent-row min-w-0 cursor-pointer rounded-md px-2 py-1 text-[13px] leading-5',
        'text-muted-foreground worktree-agent-row-hover',
        sessionList && 'text-[13.5px]',
        hasChildDisclosure && 'worktree-agent-lineage-parent-row',
        isLineageChild && 'worktree-agent-lineage-child-row',
        'flex min-h-8 pointer-coarse:min-h-11 gap-2',
        branchSubtitle ? 'items-start' : 'items-center',
        highlighted && 'bg-worktree-sidebar-accent',
        sendTargetStatus === 'sending' && 'cursor-progress opacity-75',
        sendTargetStatus === 'disabled' && 'cursor-default opacity-60'
      )}
      onClickCapture={sendTargetRow.onClickCapture}
      onClick={handleActivate}
      onMouseDown={(e) => {
        e.stopPropagation()
        sendTargetRow.onMouseDown(e)
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onDragStart={(e) => e.stopPropagation()}
      data-workspace-agent-row={agent.paneKey}
      data-sidebar-fade-group=""
      data-focused-agent-pane={highlighted ? 'true' : undefined}
      data-current={view?.current ? 'true' : undefined}
      aria-current={view?.current ? 'true' : undefined}
      aria-description={parentConversationDescription}
      data-agent-send-target={sendTargetStatus}
      role={agent.lineage ? 'treeitem' : undefined}
      aria-level={agent.lineage ? agent.lineage.depth + 1 : undefined}
      aria-expanded={hasChildDisclosure ? childAgentsExpanded : undefined}
      title={sendTargetDisabledReason}
    >
      {rowBody}
    </div>
  )
})
