import React, { useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, Folder, Loader2 } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import type { Bot } from '../../../../../shared/bot-types'
import { WorkerIdentityLabel } from '@/components/worker-identity/WorkerIdentityLabel'
import {
  drillIntoBotDispatch,
  useBotDispatches,
  type BotDispatchEntry
} from './bot-dispatches-model'
import { dispatchIdentity, useDispatchRouteIdentities } from './use-dispatch-route-identities'

function DispatchStatusDot({ bucket }: { bucket: BotDispatchEntry['bucket'] }): React.JSX.Element {
  if (bucket === 'needs-you') {
    return (
      <span
        className="size-2 shrink-0 rounded-full bg-amber-500 motion-safe:animate-pulse"
        aria-hidden="true"
      />
    )
  }
  if (bucket === 'running') {
    return (
      <Loader2
        className="size-3 shrink-0 text-sky-500 motion-safe:animate-spin"
        aria-hidden="true"
      />
    )
  }
  return <span className="size-2 shrink-0 rounded-full bg-emerald-500/80" aria-hidden="true" />
}

function DispatchCount({
  grouped,
  t
}: {
  grouped: ReturnType<typeof useBotDispatches>
  t: ReturnType<typeof useTranslate>
}): React.JSX.Element | null {
  if (grouped.totalCount <= 1) {
    return null
  }
  return (
    <span className="shrink-0 tabular-nums text-[11px] text-muted-foreground">
      {grouped.activeCount > 0
        ? t('bots.dispatches.inlineActiveCount', '{{active}}/{{total}} 进行中', {
            active: grouped.activeCount,
            total: grouped.totalCount
          })
        : grouped.needsYou.length > 0
          ? t('bots.dispatches.inlineNeedsYouCount', '{{count}} 项待确认', {
              count: grouped.needsYou.length
            })
          : t('bots.dispatches.inlineTotalCount', '{{total}} 个子任务', {
              total: grouped.totalCount
            })}
    </span>
  )
}

/**
 * Layer 1 (In-chat inline collaboration activity bar):
 * Compact collapsible strip at the top of a Bot's main chat summarizing dispatched sub-sessions.
 * Rows open the sub-session on click with a hover arrow, and the expanded list scrolls inside a cap.
 */
export function BotInlineDispatchesBar({ bot }: { bot: Bot }): React.JSX.Element | null {
  const t = useTranslate()
  const grouped = useBotDispatches(bot)
  const [expanded, setExpanded] = useState(false)
  const ordered = useMemo<BotDispatchEntry[]>(
    () => [...grouped.needsYou, ...grouped.running, ...grouped.completed],
    [grouped]
  )
  const routes = useDispatchRouteIdentities(ordered)
  const showProjectBadge = useMemo(
    () => new Set(ordered.map((entry) => entry.projectName).filter(Boolean)).size > 1,
    [ordered]
  )

  if (grouped.totalCount === 0) {
    return null
  }

  const lead = ordered[0]!

  return (
    <div data-bot-inline-dispatches="" className="mx-auto w-full max-w-3xl px-3 pt-1.5">
      <div className="rounded-lg border border-border/60 bg-muted/25 text-xs transition-colors">
        <div className="flex min-w-0 items-center px-1 py-0.5">
          <button
            type="button"
            data-bot-inline-dispatches-toggle=""
            aria-expanded={expanded}
            onClick={() => setExpanded((prev) => !prev)}
            className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-1.5 py-1 text-left transition-colors hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {expanded ? (
              <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            ) : (
              <ChevronRight
                className="size-3.5 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
            )}
            <span className="flex size-3 shrink-0 items-center justify-center">
              <DispatchStatusDot bucket={lead.bucket} />
            </span>
            <span
              className="min-w-0 flex-1 truncate font-medium text-foreground"
              title={lead.title}
            >
              {lead.title}
            </span>
            <DispatchCount grouped={grouped} t={t} />
          </button>
        </div>

        {expanded ? (
          <div
            data-bot-inline-dispatches-list=""
            className="scrollbar-sleek flex max-h-[min(30vh,13rem)] flex-col gap-0.5 overflow-y-auto overscroll-contain border-t border-border/50 px-1 py-1"
          >
            {ordered.map((entry) => {
              const tooltip = [entry.title, entry.summary, entry.projectName]
                .filter(Boolean)
                .join('\n')
              return (
                <button
                  key={entry.id}
                  type="button"
                  data-bot-inline-dispatch-row={entry.worktreeId}
                  data-bot-inline-dispatch-open={entry.worktreeId}
                  onClick={() => drillIntoBotDispatch(bot, entry.worktreeId)}
                  title={tooltip}
                  aria-label={`${t('bots.dispatches.viewSubsession', '查看子会话')}: ${entry.title}`}
                  className="group/row relative flex w-full min-w-0 items-start gap-2 rounded-md px-1.5 py-1.5 pr-6 text-left transition-colors hover:bg-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="mt-0.5 flex size-3 shrink-0 items-center justify-center">
                    <DispatchStatusDot bucket={entry.bucket} />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span
                      data-bot-inline-dispatch-title=""
                      className="min-w-0 truncate text-xs font-medium text-foreground"
                      title={entry.title}
                    >
                      {entry.title}
                    </span>
                    <span className="flex min-w-0 items-center gap-1">
                      {showProjectBadge && entry.projectName ? (
                        <span
                          data-bot-dispatch-project-badge=""
                          className="inline-flex shrink-0 items-center gap-1 rounded bg-background/70 px-1 text-[10px] text-muted-foreground"
                        >
                          <Folder className="size-2.5 shrink-0" aria-hidden="true" />
                          <span className="max-w-[88px] truncate">{entry.projectName}</span>
                        </span>
                      ) : null}
                      {entry.summary ? (
                        <span
                          className={cn(
                            'min-w-0 flex-1 truncate text-[11px]',
                            entry.bucket === 'needs-you'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-muted-foreground'
                          )}
                        >
                          {entry.summary}
                        </span>
                      ) : (
                        <span className="min-w-0 flex-1" />
                      )}
                      <WorkerIdentityLabel
                        {...dispatchIdentity(entry, routes)}
                        excludeElapsed
                        className="max-w-[72%] shrink-0 gap-0.5 text-[10.5px]"
                      />
                    </span>
                  </span>
                  <ChevronRight
                    className="absolute top-1/2 right-1.5 size-3.5 -translate-y-1/2 text-muted-foreground opacity-0 transition-opacity group-hover/row:opacity-100 group-focus-visible/row:opacity-100"
                    aria-hidden="true"
                  />
                </button>
              )
            })}
          </div>
        ) : null}
      </div>
    </div>
  )
}
