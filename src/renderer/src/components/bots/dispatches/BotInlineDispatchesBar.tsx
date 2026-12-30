import { useState } from 'react'
import {
  Check,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  CircleStop,
  Folder,
  Loader2
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { formatAgentTypeLabel } from '../../../../../shared/agent-status/presentation/agent-type-label'
import type { Bot } from '../../../../../shared/bot-types'
import { drillIntoBotDispatch, openBotDispatchItemDetail } from './bot-dispatch-navigation'
import { BotItemQuickComment } from '../items/BotItemQuickComment'
import { usePageDispatches, type BotDispatchEntry } from './bot-dispatches-model'
import { WorkerIdentityLabel } from '@/components/worker-identity/WorkerIdentityLabel'
import { dispatchIdentity, useDispatchRouteIdentities } from './use-dispatch-route-identities'

export function DispatchStatus({ entry }: { entry: BotDispatchEntry }): React.JSX.Element {
  if (entry.bucket === 'needs-you') {
    return <CircleAlert className="size-4 shrink-0 text-status-warning-text" aria-hidden />
  }
  if (entry.bucket === 'running') {
    return (
      <Loader2
        className="size-4 shrink-0 text-status-warning motion-safe:animate-spin"
        aria-hidden
      />
    )
  }
  return entry.worker?.worker?.state === 'completed' || entry.status === 'done' ? (
    <CircleCheck className="size-4 shrink-0 text-status-success" aria-hidden />
  ) : (
    <CircleStop className="size-4 shrink-0 text-muted-foreground" aria-hidden />
  )
}

export function BotInlineDispatchesBar({ bot }: { bot: Bot }): React.JSX.Element | null {
  const t = useTranslate()
  const { active } = usePageDispatches()
  const [expanded, setExpanded] = useState(false)
  const [commenting, setCommenting] = useState(false)
  const [selected, setSelected] = useState<string>()
  const routes = useDispatchRouteIdentities(active)
  const lead = active.find((entry) => entry.id === selected) ?? active[0]
  if (!lead) {
    return null
  }
  const open = (entry: BotDispatchEntry) => (
    <Button
      variant="ghost"
      size="sm"
      data-bot-inline-dispatch-open={entry.id}
      onClick={() => drillIntoBotDispatch(bot, entry)}
    >
      {t('bots.dispatches.viewSubsession', 'View session')}
      <ChevronRight />
    </Button>
  )
  return (
    <div
      data-bot-inline-dispatches=""
      className="@container shrink-0 border-b border-border px-3 pb-3 @min-[640px]/bot:px-6"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          setExpanded(false)
        }
      }}
    >
      <div className="overflow-hidden rounded-lg border border-border/60">
        <div className="flex items-center gap-2 bg-muted/60 px-2 py-1">
          <Button
            variant="ghost"
            size="sm"
            aria-expanded={expanded}
            data-bot-inline-dispatches-toggle=""
            onClick={() => setExpanded(!expanded)}
            className="min-w-0 flex-1 shrink justify-start"
          >
            <ChevronRight className={expanded ? 'rotate-90' : ''} />
            {expanded ? (
              <>
                {t('bots.dispatches.active', 'Active sessions')}
                <span className="text-xs tabular-nums text-muted-foreground">{active.length}</span>
              </>
            ) : (
              <>
                <DispatchStatus entry={lead} />
                <span className="truncate">
                  {lead.bucket === 'needs-you'
                    ? t('bots.dispatches.confirm', 'Needs approval · {{task}}', {
                        task: lead.title
                      })
                    : lead.summary || lead.title}
                </span>
                {lead.projectName && (
                  <span className="hidden max-w-1/4 shrink-0 items-center gap-1 border-l border-border pl-2 text-xs font-normal text-muted-foreground @min-[460px]:flex">
                    <Folder className="size-3.5" />
                    <span className="truncate">{lead.projectName}</span>
                  </span>
                )}
                {lead.agentType && (
                  <span className="hidden max-w-1/5 shrink-0 truncate text-xs font-normal text-muted-foreground @min-[620px]:block">
                    {formatAgentTypeLabel(lead.agentType)}
                  </span>
                )}
                <WorkerIdentityLabel
                  {...dispatchIdentity(lead, routes)}
                  className="hidden max-w-[40%] min-w-0 shrink @min-[520px]/bot:inline-flex"
                />
              </>
            )}
          </Button>
          {!expanded && lead.itemUid ? (
            <>
              <Button
                variant="ghost-muted"
                size="sm"
                aria-expanded={commenting}
                onClick={() => setCommenting(!commenting)}
              >
                {t('bots.items.comment.label', 'Comment')}
              </Button>
              <Button
                variant="ghost-muted"
                size="sm"
                onClick={() => openBotDispatchItemDetail(bot, lead.itemUid)}
              >
                {t('bots.needsYou.view', 'View')}
              </Button>
            </>
          ) : null}
          {!expanded && open(lead)}
        </div>
        {commenting && !expanded && lead.itemUid ? (
          <div className="border-t border-border px-2 pt-2">
            <BotItemQuickComment
              key={lead.itemUid}
              bot={bot}
              uid={lead.itemUid}
              onSent={() => setCommenting(false)}
            />
          </div>
        ) : null}
        {expanded && (
          <div
            data-bot-inline-dispatches-list=""
            className="scrollbar-sleek max-h-[25vh] divide-y divide-border overflow-y-auto border-t border-border px-2"
          >
            {active.map((entry) => (
              <div
                key={entry.id}
                data-bot-inline-dispatch-row={entry.id}
                className="flex min-h-11 items-center gap-1"
              >
                <Button
                  variant="ghost-inset"
                  size="sm"
                  className="min-w-0 flex-1 shrink justify-start"
                  aria-pressed={entry === lead}
                  onClick={() => {
                    setSelected(entry.id)
                    setExpanded(false)
                  }}
                >
                  <DispatchStatus entry={entry} />
                  <span className="truncate">{entry.title}</span>
                  <WorkerIdentityLabel
                    {...dispatchIdentity(entry, routes)}
                    className="max-w-[45%] min-w-0 shrink-0"
                  />
                  {entry.agentType && (
                    <span className="hidden max-w-1/4 shrink-0 truncate font-normal text-muted-foreground @min-[490px]:block">
                      {formatAgentTypeLabel(entry.agentType)}
                    </span>
                  )}
                  {entry === lead && <Check className="text-chat-unread" />}
                </Button>
                {entry.itemUid && (
                  <Button
                    variant="ghost-muted"
                    size="sm"
                    className="hidden @min-[390px]:inline-flex"
                    onClick={() => openBotDispatchItemDetail(bot, entry.itemUid)}
                  >
                    {t('bots.dispatches.activity', 'Activity and comments')}
                  </Button>
                )}
                {open(entry)}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
