import React, { useEffect, useRef, useState } from 'react'
import {
  CircleAlert,
  GitBranch,
  Loader2,
  MessageCircleQuestion,
  PauseCircle,
  PenLine,
  ShieldAlert
} from 'lucide-react'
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
  branch,
  isChildWorktree = false
}: {
  branch: string
  isChildWorktree?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <span
      data-compact-agent-branch=""
      className="inline-flex min-w-0 items-center gap-1 font-mono text-[11px] leading-4 text-muted-foreground/75"
    >
      <GitBranch className="size-2.5 shrink-0 opacity-75" aria-hidden="true" />
      <span className="truncate">{branch}</span>
      {isChildWorktree ? (
        <span className="shrink-0 font-sans text-[10px] text-muted-foreground/70">
          · {t('sidebar.quickActions.childBranchTag', 'Child')}
        </span>
      ) : null}
    </span>
  )
}

/** Model avatar represents the agent/model only; execution and unread states live on the right. */
export function CompactAgentBrandAvatar({
  agentType,
  state
}: {
  agentType: string
  state?: AgentDotState
  unread?: boolean
  reviewReady?: boolean
}): React.JSX.Element {
  return (
    <span
      data-compact-agent-avatar=""
      data-avatar-state={state ?? 'idle'}
      title={formatAgentTypeLabel(agentType)}
      className="relative grid size-5 shrink-0 place-items-center rounded-md border border-border/60 bg-card/85 shadow-2xs"
    >
      <AgentTypeIcon agentType={agentType} size={13} />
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
  if (kind === 'idle') {
    return null
  }
  if (kind === 'working' || kind === 'monitoring') {
    return (
      <Loader2
        aria-hidden="true"
        data-compact-status-icon={kind}
        className="size-3.5 shrink-0 text-sky-500 motion-safe:animate-spin"
      />
    )
  }
  if (kind === 'permission' || kind === 'input' || kind === 'unconfirmed') {
    const Icon =
      kind === 'permission' ? ShieldAlert : kind === 'input' ? MessageCircleQuestion : CircleAlert
    return (
      <span
        data-compact-status-icon={kind}
        className="relative inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-amber-500/15 text-amber-500 motion-safe:animate-pulse"
      >
        <Icon aria-hidden="true" className="size-3 shrink-0" />
      </span>
    )
  }
  if (kind === 'done') {
    return null
  }
  if (kind === 'failed') {
    return (
      <CircleAlert
        aria-hidden="true"
        data-compact-status-icon="failed"
        className={cn('size-3.5 shrink-0 text-destructive', settling && 'sidebar-status-settle')}
      />
    )
  }
  if (kind === 'interrupted') {
    return (
      <PauseCircle
        aria-hidden="true"
        data-compact-status-icon="interrupted"
        className="size-3.5 shrink-0 text-muted-foreground/75"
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
  statusDetail
}: {
  state: AgentDotState
  unread?: boolean
  reviewReady?: boolean
  hasDraft?: boolean
  draftPreview?: string | null
  shortTime?: string | null
  highlighted?: boolean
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

  const icon = renderExecutionStatusGlyph({ kind, settling })
  const trimmedDraftPreview = draftPreview?.trim() || null
  const showDraft = Boolean(hasDraft || trimmedDraftPreview)

  if (!showUnreadDot && !icon && !showDraft && !shortTime) {
    return null
  }

  const unreadDot = showUnreadDot ? (
    <span
      aria-label={t('sidebar.sessionStatus.unread', 'Unread')}
      data-compact-unread-dot=""
      className={cn(
        'size-2 shrink-0 rounded-full bg-blue-600',
        settling && 'sidebar-status-settle'
      )}
    />
  ) : null

  const draftTooltip = [t('sidebar.sessionStatus.draft', 'Draft'), trimmedDraftPreview]
    .filter(Boolean)
    .join('\n')

  const draftGlyph = showDraft ? (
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
      data-compact-unread={showUnreadDot ? 'true' : 'false'}
      className="inline-flex shrink-0 items-center gap-1.5"
    >
      {unreadDot && !icon ? (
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
        unreadDot
      )}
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
      ) : null}
      {draftGlyph}
      {shortTime ? (
        <span
          className={cn(
            'shrink-0 text-xs tabular-nums',
            showUnreadDot
              ? 'font-medium text-blue-600 dark:text-blue-400'
              : highlighted
                ? 'text-foreground/75'
                : 'text-muted-foreground/60'
          )}
        >
          {shortTime}
        </span>
      ) : null}
    </span>
  )
}
