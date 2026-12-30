import {
  CircleAlert,
  CircleDashed,
  CircleHelp,
  CircleStop,
  LoaderCircle,
  PenLine,
  type LucideIcon
} from 'lucide-react'
import { agentStateLabel, type AgentDotState } from '@/components/agent/status/AgentStateDot'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { resolveCompactAgentStatusPresentation } from './compact-agent-status-presentation'

type SessionMark =
  | { kind: 'ask'; text: string }
  | { kind: 'failed'; text: string }
  | { kind: 'icon'; icon: LucideIcon; className: string }
  | { kind: 'unread' }

const QUIET = 'text-muted-foreground/80'

/** Words only where the user has to act; every other state is a shape, so none relies on color alone. */
function sessionMark(
  state: AgentDotState,
  unread: boolean,
  hasDraft: boolean,
  t: Translate
): SessionMark | null {
  switch (state) {
    case 'blocked':
      return { kind: 'ask', text: t('sidebar.sessionStatus.needsApproval', 'Approve') }
    case 'waiting':
      return { kind: 'ask', text: t('sidebar.sessionStatus.needsAnswer', 'Answer') }
    case 'permission':
      return { kind: 'ask', text: t('sidebar.cardSlot.needsYou', 'Needs you') }
    case 'working':
      return {
        kind: 'icon',
        icon: LoaderCircle,
        className: 'text-status-success motion-safe:animate-spin'
      }
    case 'monitoring':
      return {
        kind: 'icon',
        icon: CircleDashed,
        className: 'text-status-success motion-safe:animate-pulse'
      }
    case 'failed':
      return unread
        ? { kind: 'failed', text: agentStateLabel(state, t) }
        : { kind: 'icon', icon: CircleAlert, className: 'text-destructive' }
    case 'done':
    case 'idle':
    case 'interrupted':
    case 'unverifiable':
    case 'unconfirmed':
      return settledMark(state, unread, hasDraft)
  }
}

function settledMark(
  state: 'done' | 'idle' | 'interrupted' | 'unverifiable' | 'unconfirmed',
  unread: boolean,
  hasDraft: boolean
): SessionMark | null {
  if (resolveCompactAgentStatusPresentation(state, { unread }).showUnreadDot) {
    return { kind: 'unread' }
  }
  if (hasDraft) {
    return { kind: 'icon', icon: PenLine, className: QUIET }
  }
  if (state === 'done' || state === 'idle') {
    return null
  }
  return {
    kind: 'icon',
    icon: state === 'interrupted' ? CircleStop : CircleHelp,
    className: QUIET
  }
}

/** The right edge of a session row: what it needs or is doing, then how long ago. */
export function SessionStatusMark({
  state,
  unread = false,
  hasDraft = false,
  draftPreview,
  shortTime,
  statusDetail
}: {
  state: AgentDotState
  unread?: boolean
  hasDraft?: boolean
  draftPreview?: string | null
  /** Left out where the mark stands for a whole project. */
  shortTime?: string | null
  statusDetail?: string | null
}): React.JSX.Element | null {
  const t = useTranslate()
  const mark = sessionMark(state, unread, hasDraft, t)
  const label = agentStateLabel(state, t)
  const time = shortTime ? (
    <span
      data-compact-short-time=""
      className={cn(
        'min-w-6 shrink-0 text-right text-[11px] tabular-nums',
        mark?.kind === 'unread' ? 'font-medium text-unread' : 'text-muted-foreground/70'
      )}
    >
      {shortTime}
    </span>
  ) : null
  if (!mark) {
    return time
  }
  const worded = mark.kind === 'ask' || mark.kind === 'failed'
  const tooltip = [
    mark.kind === 'unread' ? `${label} · ${t('sidebar.sessionStatus.unread', 'Unread')}` : label,
    statusDetail?.trim(),
    hasDraft ? `${t('sidebar.sessionStatus.draft', 'Draft')} ${draftPreview?.trim() ?? ''}` : null,
    worded ? shortTime : null
  ]
    .filter(Boolean)
    .join('\n')
  return (
    <span data-session-status={state} className="inline-flex shrink-0 items-center gap-1.5">
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            role="img"
            aria-label={worded ? `${mark.text} · ${label}` : label}
            data-compact-unread-dot={mark.kind === 'unread' ? '' : undefined}
            className="inline-flex items-center justify-center"
          >
            {mark.kind === 'ask' ? (
              <span className="rounded-full bg-agent-question/12 px-1.5 text-[11px] leading-[18px] font-semibold whitespace-nowrap text-agent-question-text">
                {mark.text}
              </span>
            ) : mark.kind === 'failed' ? (
              <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold whitespace-nowrap text-destructive">
                <CircleAlert aria-hidden className="size-3.5" />
                {mark.text}
              </span>
            ) : mark.kind === 'unread' ? (
              <span className="size-[7px] rounded-full bg-unread" />
            ) : (
              <mark.icon aria-hidden className={cn('size-3.5', mark.className)} strokeWidth={2} />
            )}
          </span>
        </TooltipTrigger>
        <TooltipContent side="right" sideOffset={6} className="max-w-60 whitespace-pre-line">
          {tooltip}
        </TooltipContent>
      </Tooltip>
      {worded ? null : time}
    </span>
  )
}
