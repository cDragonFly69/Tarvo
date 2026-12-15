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

/**
 * Layer 1 (In-chat inline collaboration activity bar):
 * Compact collapsible strip at the top of a Bot's main chat summarizing dispatched sub-sessions
 * with project badge, status, collaboration summary, and direct "查看子会话 ›" drill-in.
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

  if (grouped.totalCount === 0) {
    return null
  }

  const lead = ordered[0]!

  return (
    <div data-bot-inline-dispatches="" className="mx-auto w-full max-w-3xl px-4 pt-2">
      <div className="rounded-lg border border-border/70 bg-muted/35 text-xs transition-colors">
        <div className="flex items-center gap-2 px-2.5 py-1.5">
          <button
            type="button"
            data-bot-inline-dispatches-toggle=""
            aria-expanded={expanded}
            onClick={() => setExpanded((prev) => !prev)}
            className="flex min-w-0 flex-1 items-center gap-2 text-left"
          >
            {expanded ? (
              <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            ) : (
              <ChevronRight
                className="size-3.5 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
            )}
            <DispatchStatusDot bucket={lead.bucket} />
            <span className="truncate font-medium text-foreground">{lead.title}</span>
            {lead.projectName ? (
              <span
                data-bot-dispatch-project-badge=""
                className="inline-flex shrink-0 items-center gap-1 rounded bg-background/80 px-1.5 py-0.5 text-[11px] text-muted-foreground ring-1 ring-border/60"
              >
                <Folder className="size-2.5 shrink-0" aria-hidden="true" />
                <span className="max-w-[120px] truncate">{lead.projectName}</span>
              </span>
            ) : null}
            <WorkerIdentityLabel
              {...dispatchIdentity(lead, routes)}
              className="hidden max-w-[40%] min-w-0 shrink sm:inline-flex"
            />
            {lead.summary && !expanded ? (
              <span className="hidden min-w-0 flex-1 truncate text-muted-foreground sm:inline">
                · {lead.summary}
              </span>
            ) : null}
            {grouped.totalCount > 1 ? (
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
            ) : null}
          </button>
          <button
            type="button"
            data-bot-inline-dispatch-open={lead.worktreeId}
            onClick={() => drillIntoBotDispatch(bot, lead.worktreeId)}
            className="inline-flex shrink-0 items-center gap-0.5 rounded px-1.5 py-0.5 text-[11.5px] font-medium text-primary transition-colors hover:bg-primary/10"
          >
            <span>{t('bots.dispatches.viewSubsession', '查看子会话')}</span>
            <ChevronRight className="size-3" aria-hidden="true" />
          </button>
        </div>

        {expanded ? (
          <div
            data-bot-inline-dispatches-list=""
            className="flex flex-col gap-1 border-t border-border/60 px-2.5 py-2"
          >
            {ordered.map((entry) => (
              <div
                key={entry.id}
                data-bot-inline-dispatch-row={entry.worktreeId}
                className="flex items-center gap-2 rounded-md px-1.5 py-1 transition-colors hover:bg-accent/50"
              >
                <DispatchStatusDot bucket={entry.bucket} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="min-w-0 truncate font-medium text-foreground">
                      {entry.title}
                    </span>
                    {entry.projectName ? (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded bg-background/80 px-1.5 py-0.5 text-[10.5px] text-muted-foreground ring-1 ring-border/50">
                        <Folder className="size-2.5 shrink-0" aria-hidden="true" />
                        <span className="max-w-[110px] truncate">{entry.projectName}</span>
                      </span>
                    ) : null}
                    <WorkerIdentityLabel
                      {...dispatchIdentity(entry, routes)}
                      className="max-w-[45%] min-w-0 shrink-0"
                    />
                  </div>
                  {entry.summary ? (
                    <p
                      className={cn(
                        'truncate text-[11px]',
                        entry.bucket === 'needs-you'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-muted-foreground'
                      )}
                    >
                      {entry.summary}
                    </p>
                  ) : null}
                </div>
                <button
                  type="button"
                  data-bot-inline-dispatch-open={entry.worktreeId}
                  onClick={() => drillIntoBotDispatch(bot, entry.worktreeId)}
                  className="inline-flex shrink-0 items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] font-medium text-primary transition-colors hover:bg-primary/10"
                >
                  <span>{t('bots.dispatches.viewSubsession', '查看子会话')}</span>
                  <ChevronRight className="size-3" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  )
}
