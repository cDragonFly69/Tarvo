import { createContext, useContext, useMemo, useState } from 'react'
import { ArrowUpRight, Square } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useNow } from '@/lib/window-activity/use-now'
import { canStopOrchestrationWorker } from '@/lib/stop-orchestration-worker'
import { botTarget } from '@/lib/bot-hosts'
import { useTranslate } from '@/i18n/use-translate'
import type { Bot } from '../../../../../shared/bot-types'
import {
  botItemLinksOnePerChain,
  type BotItem,
  type BotItemLinkView
} from '../../../../../shared/bots/bot-items'
import { botItemWorkerRow } from '../../../../../shared/bots/bot-item-link-rows'
import type { BotWorkerRow } from '../../../../../shared/bots/bot-activity-model'
import { formatAgentTypeLabel } from '../../../../../shared/agent-status/presentation/agent-type-label'
import {
  botChatTreeWorkerOpen,
  botChatTreeWorkerRunning,
  WorkerStateIcon
} from '../BotChatTreeWorkerRow'
import { useWorkerStop, WorkerActivityDetails } from '../WorkerActivityRow'
import { WorkerIdentityLabel } from '@/components/worker-identity/WorkerIdentityLabel'
import { NO_ACTIVITY } from '../use-bot-activity'
import { dispatchWorkers } from '../dispatches/bot-dispatches-model'
import { drillIntoBotDispatch } from '../dispatches/bot-dispatch-navigation'
import { WorkerHandoverBanner } from '../WorkerHandoverBanner'
import { workerHandoverOpener } from '../worker-handover-open'
import { BotWorkerQuotaFallbackCard } from '../BotWorkerQuotaFallbackCard'
import { useBotNow } from '../use-bot-now'
import type {
  BotWorkerQuotaFallbackBlock,
  BotWorkerQuotaFallbackChoice
} from '../../../../../shared/bots/bot-worker-quota-fallback'
import type { WorkerQuotaSwitchResult } from '../worker-quota-switch-actions'

type ItemQuotaSwitch = {
  block: BotWorkerQuotaFallbackBlock
  confirm: (
    block: BotWorkerQuotaFallbackBlock,
    choice: BotWorkerQuotaFallbackChoice
  ) => Promise<void>
  wait: (block: BotWorkerQuotaFallbackBlock) => Promise<WorkerQuotaSwitchResult>
  stop: (block: BotWorkerQuotaFallbackBlock) => Promise<void>
  dismiss: (blockId: string) => void
}

export const BotItemActivityContext = createContext(NO_ACTIVITY)

export function BotItemWorkers({
  bot,
  item,
  chat
}: {
  bot: Bot
  item: BotItem
  chat: string
}): React.JSX.Element | null {
  const activity = useContext(BotItemActivityContext)
  const byId = useMemo(
    () => new Map(dispatchWorkers(activity).map((row) => [row.dispatchId, row])),
    [activity]
  )
  const workers = botItemLinksOnePerChain(item.links).filter((link) => link.kind === 'dispatch')
  const now = useBotNow(bot)
  if (!workers.length) {
    return null
  }
  const quotaSwitchFor = (
    link: Extract<BotItemLinkView, { kind: 'dispatch' }>,
    record: BotWorkerRow | undefined
  ): ItemQuotaSwitch | null => {
    const dispatchIds = new Set(
      [link.latest, link.ref, record?.worker?.dispatchId].filter((value): value is string =>
        Boolean(value)
      )
    )
    const sessionId = record?.worker?.chatSessionId ?? null
    const block = now.quotaFallbacks.find(
      (candidate) =>
        dispatchIds.has(candidate.dispatchId) ||
        (sessionId !== null && candidate.sessionId === sessionId)
    )
    if (!block) {
      return null
    }
    return {
      block,
      confirm: now.submitQuotaFallback,
      wait: now.waitQuotaFallback,
      stop: now.stopQuotaFallback,
      dismiss: now.dismissQuotaFallback
    }
  }
  return (
    <div className="scrollbar-sleek max-h-48 divide-y divide-border overflow-y-auto border-y border-border">
      {workers.map((link) => (
        <WorkerRow
          key={link.latest ?? link.ref}
          bot={bot}
          link={link}
          record={byId.get(link.latest ?? link.ref)}
          itemUid={item.uid}
          chat={chat}
          quotaSwitch={quotaSwitchFor(link, byId.get(link.latest ?? link.ref))}
        />
      ))}
    </div>
  )
}

function WorkerRow({
  bot,
  link,
  record,
  itemUid,
  chat,
  quotaSwitch
}: {
  bot: Bot
  record: BotWorkerRow | undefined
  itemUid: string
  link: Extract<BotItemLinkView, { kind: 'dispatch' }>
  chat: string
  quotaSwitch: ItemQuotaSwitch | null
}): React.JSX.Element {
  const t = useTranslate()
  const worker = botItemWorkerRow(link, record?.worker ?? null)
  const [confirm, setConfirm] = useState(false)
  const agent = record?.worker?.agent ?? worker.agent
  const worktreeId = record?.workspaceId ?? null
  const handover = worker.handover ?? link.handover ?? null
  const active =
    !handover && (record?.worker ? record.worker.state === 'working' : link.state === 'working')
  const open =
    record && !worker.neverStarted
      ? () =>
          drillIntoBotDispatch(bot, { worker: record, worktreeId, itemUid, title: worker.title })
      : botChatTreeWorkerOpen(bot, worker)
  const canStop =
    active &&
    botChatTreeWorkerRunning(worker) &&
    Boolean(worker.dispatchId) &&
    canStopOrchestrationWorker(botTarget(bot))
  const { stopping, stop } = useWorkerStop(worker.dispatchId ?? '')
  const now = useNow(60_000)
  const end = active ? now : worker.settledAt
  const elapsed =
    worker.startedAt && end && end >= worker.startedAt
      ? Math.floor((end - worker.startedAt) / 60000)
      : null
  return (
    <div className="min-w-0" data-bot-item-worker={worker.dispatchId ?? link.latest ?? link.ref}>
      <div className="flex min-w-0 flex-wrap items-center gap-1 py-2.5 text-[13px]">
        <HoverCard openDelay={400} closeDelay={100}>
          <HoverCardTrigger asChild>
            <button
              type="button"
              disabled={!open}
              onClick={open}
              className="flex min-h-8 min-w-0 flex-1 items-center gap-2 rounded-md font-medium hover:bg-accent"
            >
              <WorkerStateIcon state={worker.state} />
              <span className="truncate">
                {agent ? formatAgentTypeLabel(agent) : t('bots.items.worker', 'Worker')}
              </span>
              <WorkerIdentityLabel
                agent={agent}
                routeProviderId={worker.routeProviderId}
                model={worker.model}
                effort={worker.effort}
                startedAt={worker.startedAt > 0 ? worker.startedAt : null}
                settledAt={
                  worker.settledAt != null && worker.settledAt > 0 ? worker.settledAt : null
                }
                live={canStop}
                workspaceId={worker.worktreeId ?? null}
                task={worker.title}
                excludeElapsed
                className="max-w-[55%] min-w-0 shrink"
              />
              {elapsed !== null && (
                <span className="truncate text-xs font-normal text-muted-foreground">
                  {elapsed === 0
                    ? t('bots.items.shortRun', 'Under a minute')
                    : t('bots.items.duration', '{{count}} min', { count: elapsed })}
                </span>
              )}
            </button>
          </HoverCardTrigger>
          <HoverCardContent side="bottom" align="start" variant="workspace-details">
            <WorkerActivityDetails
              title={worker.title}
              agent={agent ?? undefined}
              routeProviderId={worker.routeProviderId}
              model={worker.model}
              effort={worker.effort}
              progressNote={record?.worker?.progressNote ?? undefined}
              summary={worker.summary}
              chat={chat}
              workspaceId={worktreeId ?? worker.worktreeId ?? null}
            />
          </HoverCardContent>
        </HoverCard>
        <Button type="button" size="sm" variant="ghost" disabled={!open} onClick={open}>
          {t('bots.items.openSession', 'Open session')}
          <ArrowUpRight />
        </Button>
        {canStop && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost-destructive"
                size="icon-xs"
                aria-label={t('bots.activity.stopWorker', 'Stop {{value0}}', {
                  value0: worker.title
                })}
                disabled={stopping}
                onClick={() => setConfirm(true)}
              >
                <Square className="size-3 fill-current" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t('bots.items.stopExecution', 'Stop worker')}</TooltipContent>
          </Tooltip>
        )}
        {canStop && confirm && (
          <Dialog open onOpenChange={setConfirm}>
            <DialogContent surface="security" className="sm:max-w-sm">
              <DialogHeader>
                <DialogTitle>{t('bots.items.stopConfirm', 'Stop this worker?')}</DialogTitle>
                <DialogDescription className="[overflow-wrap:anywhere]">
                  {worker.title}
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button variant="outline" onClick={() => setConfirm(false)}>
                  {t('common.cancel', 'Cancel')}
                </Button>
                <Button
                  variant="destructive"
                  onClick={() => {
                    setConfirm(false)
                    stop()
                  }}
                >
                  {t('bots.items.stopExecution', 'Stop worker')}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        )}
      </div>
      {handover ? (
        <WorkerHandoverBanner
          handover={handover}
          onOpen={workerHandoverOpener(bot, handover)}
          className="mb-2.5 ml-2 w-auto"
        />
      ) : quotaSwitch ? (
        <BotWorkerQuotaFallbackCard
          block={quotaSwitch.block}
          className="mb-2.5 ml-2 w-auto"
          onConfirm={(choice) => quotaSwitch.confirm(quotaSwitch.block, choice)}
          onWait={quotaSwitch.wait}
          onStop={quotaSwitch.stop}
          onDismiss={quotaSwitch.dismiss}
        />
      ) : null}
    </div>
  )
}
