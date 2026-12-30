import React, { useEffect, useRef, useState } from 'react'
import { PenLine } from 'lucide-react'
import { AgentTypeIcon } from '@/components/agent/icons/agent-type-icon'
import { agentStateLabel, type AgentDotState } from '@/components/agent/status/AgentStateDot'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { formatAgentTypeLabel } from '../../../../../../shared/agent-status/presentation/agent-type-label'
import {
  resolveCompactAgentStatusPresentation,
  type CompactAgentStatusKind
} from './compact-agent-status-presentation'

export function CompactAgentBranchSubtitle({
  branch: _branch,
  isChildWorktree: _isChildWorktree = false
}: {
  branch: string
  isChildWorktree?: boolean
}): React.JSX.Element | null {
  return null
}

/** Model avatar represents the agent/model only; execution and unread states live on the right. */
export function CompactAgentBrandAvatar({
  agentType,
  state,
  statusDot = false
}: {
  agentType: string
  state?: AgentDotState
  /** Session lists carry live state on the icon, so the row's right side stays a quiet time. */
  statusDot?: boolean
  unread?: boolean
  reviewReady?: boolean
}): React.JSX.Element {
  const kind = statusDot ? resolveCompactAgentStatusPresentation(state ?? 'idle', {}).kind : null
  const needsUser = kind === 'permission' || kind === 'input'
  const running = kind === 'working' || kind === 'monitoring'
  return (
    <span
      data-compact-agent-avatar=""
      data-avatar-state={state ?? 'idle'}
      title={formatAgentTypeLabel(agentType)}
      className="relative grid size-[18px] shrink-0 place-items-center bg-transparent"
    >
      <AgentTypeIcon agentType={agentType} size={14} />
      {needsUser || running ? (
        <span
          aria-hidden="true"
          data-compact-status-icon={kind}
          className={cn(
            'absolute -right-0.5 -bottom-0.5 size-2 rounded-full ring-2 ring-worktree-sidebar',
            needsUser ? 'bg-agent-question' : 'bg-status-success motion-safe:animate-pulse'
          )}
        />
      ) : null}
    </span>
  )
}

function isLiveExecutionKind(kind: CompactAgentStatusKind): boolean {
  return (
    kind === 'working' ||
    kind === 'monitoring' ||
    kind === 'permission' ||
    kind === 'input' ||
    kind === 'unconfirmed'
  )
}

function renderExecutionStatusGlyph({
  kind,
  settling
}: {
  kind: CompactAgentStatusKind
  settling: boolean
}): React.JSX.Element | null {
  if (kind === 'working' || kind === 'monitoring') {
    return (
      <span
        aria-hidden="true"
        data-compact-status-icon={kind}
        className="inline-flex h-3.5 shrink-0 items-center gap-0.5 text-unread"
      >
        <span className="h-1.5 w-0.5 rounded-full bg-current motion-safe:animate-[sidebar-wave_720ms_ease-in-out_infinite_alternate]" />
        <span className="h-3 w-0.5 rounded-full bg-current motion-safe:animate-[sidebar-wave_720ms_ease-in-out_-500ms_infinite_alternate]" />
        <span className="h-2 w-0.5 rounded-full bg-current motion-safe:animate-[sidebar-wave_720ms_ease-in-out_-250ms_infinite_alternate]" />
      </span>
    )
  }
  if (kind === 'permission' || kind === 'input') {
    return (
      <span
        aria-hidden="true"
        data-compact-status-icon={kind}
        className={cn(
          'size-2 shrink-0 rounded-full bg-agent-question motion-safe:animate-pulse',
          settling && 'sidebar-status-settle'
        )}
      />
    )
  }
  return null
}

/** Right-side status area: blue dot for unread, color icon for execution outcome, draft icon, short time. */
export function CompactAgentStatusPill({
  state,
  unread = false,
  reviewReady = false,
  hasDraft = false,
  draftPreview,
  shortTime,
  highlighted = false,
  minimal = false,
  statusDetail
}: {
  state: AgentDotState
  unread?: boolean
  reviewReady?: boolean
  hasDraft?: boolean
  draftPreview?: string | null
  shortTime?: string | null
  highlighted?: boolean
  minimal?: boolean
  /** Optional extra line (elapsed/completion detail or error reason) shown on icon hover. */
  statusDetail?: string | null
}): React.JSX.Element | null {
  const t = useTranslate()
  const presentation = resolveCompactAgentStatusPresentation(state, { unread, reviewReady })
  const { kind, showUnreadDot } = presentation
  const previousKindRef = useRef<CompactAgentStatusKind>(kind)
  const [settling, setSettling] = useState(false)

  useEffect(() => {
    const previous = previousKindRef.current
    previousKindRef.current = kind
    if (isLiveExecutionKind(previous) && (kind === 'done' || kind === 'failed')) {
      setSettling(true)
      const timer = setTimeout(() => setSettling(false), 380)
      return () => clearTimeout(timer)
    }
    return undefined
  }, [kind])

  const statusText = agentStateLabel(state, t)
  const tooltipLines = [
    statusText,
    statusDetail?.trim() || null,
    shortTime ? shortTime : null
  ].filter(Boolean)

  const icon = minimal ? null : renderExecutionStatusGlyph({ kind, settling })
  const trimmedDraftPreview = draftPreview?.trim() || null
  const showDraft = Boolean(hasDraft || trimmedDraftPreview)

  // Keep each row to at most one quiet indicator beside the timestamp so icons never stack.
  const showSingleUnreadDot = !icon && showUnreadDot
  const showSingleDraft = !icon && !showSingleUnreadDot && showDraft

  if (!showSingleUnreadDot && !icon && !showSingleDraft && !shortTime) {
    return null
  }

  const unreadDot = showSingleUnreadDot ? (
    <span
      aria-label={t('sidebar.sessionStatus.unread', 'Unread')}
      data-compact-unread-dot=""
      className={cn(
        'size-1.5 shrink-0 rounded-full',
        kind === 'failed' ? 'bg-destructive/80' : 'bg-unread',
        settling && 'sidebar-status-settle'
      )}
    />
  ) : null

  const draftTooltip = [t('sidebar.sessionStatus.draft', 'Draft'), trimmedDraftPreview]
    .filter(Boolean)
    .join('\n')

  const draftGlyph = showSingleDraft ? (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          data-compact-draft-icon=""
          aria-label={t('sidebar.sessionStatus.draft', 'Draft')}
          className="inline-flex items-center justify-center text-muted-foreground/80"
        >
          <PenLine aria-hidden="true" className="size-3 shrink-0" />
        </span>
      </TooltipTrigger>
      <TooltipContent side="right" sideOffset={6} className="max-w-60 whitespace-pre-line">
        {draftTooltip}
      </TooltipContent>
    </Tooltip>
  ) : null

  return (
    <span
      data-compact-status-group={kind}
      data-compact-unread={showSingleUnreadDot ? 'true' : 'false'}
      className="inline-flex shrink-0 items-center gap-1.5"
    >
      {icon ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="inline-flex items-center justify-center" aria-label={statusText}>
              {icon}
            </span>
          </TooltipTrigger>
          <TooltipContent side="right" sideOffset={6} className="max-w-60 whitespace-pre-line">
            {tooltipLines.join('\n')}
          </TooltipContent>
        </Tooltip>
      ) : unreadDot ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="inline-flex items-center justify-center" aria-label={statusText}>
              {unreadDot}
            </span>
          </TooltipTrigger>
          <TooltipContent side="right" sideOffset={6} className="max-w-60 whitespace-pre-line">
            {tooltipLines.join('\n')}
          </TooltipContent>
        </Tooltip>
      ) : (
        draftGlyph
      )}
      {shortTime ? (
        <span
          data-compact-short-time=""
          className={cn(
            'min-w-6 shrink-0 text-right tabular-nums',
            minimal ? 'text-[11px]' : 'text-xs',
            showSingleUnreadDot
              ? 'font-medium text-blue-600 dark:text-blue-400'
              : minimal
                ? highlighted
                  ? 'text-muted-foreground/80'
                  : 'text-muted-foreground/65'
                : highlighted
                  ? 'text-foreground/75'
                  : 'text-muted-foreground'
          )}
        >
          {shortTime}
        </span>
      ) : null}
    </span>
  )
}
