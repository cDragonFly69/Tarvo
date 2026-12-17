// One restrained banner on a superseded worker: where it was handed over, with a click-through.
import { ArrowRight } from 'lucide-react'
import { AgentTypeIcon } from '@/components/agent/icons/agent-type-icon'
import { NativeChatModelIcon } from '@/components/native-chat/session/options/controls/NativeChatModelIcon'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type {
  WorkerHandover,
  WorkerHandoverReason
} from '../../../../shared/workers/worker-handover'

const REASON_COPY: Record<WorkerHandoverReason, [string, string]> = {
  'quota-paused': ['bots.handover.reason.quotaPaused', 'Quota paused handover'],
  waiting: ['bots.handover.reason.waiting', 'Waiting handover'],
  failed: ['bots.handover.reason.failed', 'Failure handover'],
  superseded: ['bots.handover.reason.superseded', 'Superseded']
}

export function workerHandoverReasonLabel(t: Translate, reason: WorkerHandoverReason): string {
  const [key, fallback] = REASON_COPY[reason]
  return t(key, fallback)
}

export function WorkerHandoverBanner({
  handover,
  onOpen,
  className
}: {
  handover: WorkerHandover
  onOpen?: (() => void) | null
  className?: string
}): React.JSX.Element {
  const t = useTranslate()
  const target = handover.handedOverTo
  const title = target.title?.trim() ?? ''
  const name =
    title || target.model?.trim() || t('bots.handover.replacement', 'Replacement session')
  const identity = [target.providerLabel ?? target.providerId, target.model, target.effort]
    .filter((part): part is string => Boolean(part && part !== name && part !== title))
    .join(' · ')
  const reason = workerHandoverReasonLabel(t, handover.reason)
  const icon = target.agent ? (
    <AgentTypeIcon agentType={target.agent} size={12} />
  ) : target.model ? (
    <NativeChatModelIcon model={target.model} size={12} />
  ) : null
  return (
    <button
      type="button"
      data-worker-handover={target.dispatchId}
      data-worker-handover-reason={handover.reason}
      title={reason}
      disabled={!onOpen}
      onClick={onOpen ?? undefined}
      className={cn(
        'group flex w-full min-w-0 items-center gap-1.5 rounded-md border border-border bg-muted/40 px-2 py-1.5 text-left text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:hover:bg-muted/40 disabled:hover:text-muted-foreground',
        className
      )}
    >
      <span className="min-w-0 flex-1 truncate">
        <span>{t('bots.handover.label', 'Handed over to')} </span>
        <span className="inline-flex max-w-full items-center gap-1 align-middle font-medium text-foreground">
          {icon ? (
            <span
              data-worker-handover-icon=""
              className="flex size-3 shrink-0 items-center justify-center"
            >
              {icon}
            </span>
          ) : null}
          <span className="truncate">{name}</span>
        </span>
        {identity ? (
          <span className="ml-1.5 text-2xs text-muted-foreground">{identity}</span>
        ) : null}
      </span>
      <span className="inline-flex shrink-0 items-center gap-0.5 text-2xs font-medium text-muted-foreground group-hover:text-foreground">
        {t('bots.handover.jump', 'Jump to session')}
        <ArrowRight className="size-3" aria-hidden />
      </span>
    </button>
  )
}
