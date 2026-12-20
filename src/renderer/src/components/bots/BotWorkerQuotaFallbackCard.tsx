// A quota-blocked worker's switch card: one-click recommendations, any provider/account/model picker,
// and the wait-for-reset / stop actions, all wired to the real worker handover endpoint.
import { useMemo, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { useNow } from '@/lib/window-activity/use-now'
import { cn } from '@/lib/class-names'
import type {
  BotWorkerQuotaFallbackBlock,
  BotWorkerQuotaFallbackChoice
} from '../../../../shared/bots/bot-worker-quota-fallback'
import {
  rankWorkerQuotaCandidates,
  workerQuotaCandidateAvailable,
  workerQuotaSwitchChoice,
  type WorkerQuotaSwitchCandidate
} from '../../../../shared/bots/worker-quota-switch'
import {
  BotWorkerQuotaFallbackContext,
  BotWorkerQuotaFallbackHeader
} from './BotWorkerQuotaFallbackChrome'
import type {
  WorkerQuotaSwitchAccountOption,
  WorkerQuotaSwitchEngineOption
} from './worker-quota-switch-catalog'
import { useWorkerQuotaSwitchCatalog } from './use-worker-quota-switch-catalog'
import { WorkerQuotaSwitchQuickList } from './WorkerQuotaSwitchQuickList'
import { WorkerQuotaSwitchFreePicker } from './WorkerQuotaSwitchFreePicker'
import { WorkerQuotaSwitchCardStatus } from './WorkerQuotaSwitchCardStatus'
import { WorkerQuotaSwitchSecondaryActions } from './WorkerQuotaSwitchSecondaryActions'
import { quotaFallbackAgentLabel } from './bot-worker-quota-fallback-options'
import { botErrorMessage } from './bot-presentation'
import type { WorkerQuotaSwitchResult } from './worker-quota-switch-actions'

function resetCountdown(resetsAt: number, now: number): string {
  const minutes = Math.max(0, Math.floor((resetsAt - now) / 60_000))
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return hours > 0 ? `${hours}h ${rest}m` : `${rest}m`
}

function preferredAccount(
  engine: WorkerQuotaSwitchEngineOption | undefined,
  block: BotWorkerQuotaFallbackBlock
): WorkerQuotaSwitchAccountOption | undefined {
  if (!engine) {
    return undefined
  }
  return (
    engine.accounts.find((account) => account.current) ??
    engine.accounts.find(
      (account) => !account.exhausted && account.agent === block.agent && account.models.length > 0
    ) ??
    engine.accounts.find((account) => !account.exhausted) ??
    engine.accounts[0]
  )
}

export type BotWorkerQuotaFallbackCardProps = {
  block: BotWorkerQuotaFallbackBlock
  /** Sends the picked configuration to the backend handover; resolves once the new worker started. */
  onConfirm: (choice: BotWorkerQuotaFallbackChoice) => void | Promise<void>
  onDismiss?: (blockId: string) => void
  /** Enables quota-reset auto-continue and leaves the task paused instead of switching now. */
  onWait?: (block: BotWorkerQuotaFallbackBlock) => void | Promise<WorkerQuotaSwitchResult | void>
  /** Stops and closes the paused worker/task. */
  onStop?: (block: BotWorkerQuotaFallbackBlock) => void | Promise<void>
  className?: string
}

export function BotWorkerQuotaFallbackCard({
  block,
  onConfirm,
  onDismiss,
  onWait,
  onStop,
  className
}: BotWorkerQuotaFallbackCardProps): React.JSX.Element | null {
  const t = useTranslate()
  const now = useNow(60_000)
  const catalog = useWorkerQuotaSwitchCatalog(block)
  const [dismissed, setDismissed] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [engineAgent, setEngineAgent] = useState<string | null>(null)
  const [accountKey, setAccountKey] = useState<string | null>(null)
  const [modelChoice, setModelChoice] = useState<string | null>(null)
  const [effortChoice, setEffortChoice] = useState<string | null>(null)
  const [manualModel, setManualModel] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [saved, setSaved] = useState<{
    choice: BotWorkerQuotaFallbackChoice
    label: string
  } | null>(null)
  const [completed, setCompleted] = useState<'wait' | 'stop' | null>(null)
  const [waitOutcome, setWaitOutcome] = useState<{ scheduled: boolean; resetsAt?: number } | null>(
    null
  )
  const [error, setError] = useState<string | null>(null)

  const blockAgentLabel = block.agent
    ? quotaFallbackAgentLabel(block.agent)
    : t('bots.quotaSwitch.worker', 'Worker')
  const providerLabel = block.providerLabel?.trim() || blockAgentLabel
  const orderedEngines = catalog.engines
  const activeEngine =
    orderedEngines.find((engine) => engine.agent === engineAgent) ??
    orderedEngines.find((engine) => engine.agent === block.agent) ??
    orderedEngines[0]
  const activeAccount =
    activeEngine?.accounts.find((account) => account.key === accountKey) ??
    preferredAccount(activeEngine, block)
  const models = activeAccount?.models ?? []
  const activeModel =
    models.find((model) => model.id === modelChoice) ??
    (activeAccount?.agent === block.agent
      ? models.find((model) => model.id === block.model)
      : undefined) ??
    models[0]
  const effortOptions = activeModel?.efforts ?? []
  const effort =
    effortChoice && effortOptions.some((option) => option.value === effortChoice)
      ? effortChoice
      : (activeModel?.efforts.find((option) => option.value === activeModel.defaultEffort)?.value ??
        effortOptions[0]?.value ??
        'default')
  const effectiveModel = models.length > 0 ? (activeModel?.id ?? '') : manualModel.trim()
  const locked = busy !== null || saved !== null || completed !== null

  const quickCandidates = useMemo(
    () =>
      rankWorkerQuotaCandidates({
        blockAgent: block.agent,
        candidates: catalog.candidates
      }).filter(
        (candidate) =>
          !candidate.current && workerQuotaCandidateAvailable(candidate) && !candidate.exhausted
      ),
    [block.agent, catalog.candidates]
  )

  if (dismissed) {
    return null
  }

  const resetLabel =
    block.resetsAt !== undefined
      ? block.autoContinue
        ? t('bots.quotaFallback.continuesIn', 'Continues in {{time}}', {
            time: resetCountdown(block.resetsAt, now)
          })
        : t('bots.quotaFallback.resetsIn', 'Resets in {{time}}', {
            time: resetCountdown(block.resetsAt, now)
          })
      : t('bots.quotaFallback.waiting', 'Needs you')

  const buildChoice = (account: WorkerQuotaSwitchAccountOption): BotWorkerQuotaFallbackChoice => ({
    agent: account.agent,
    ...(account.providerId ? { providerId: account.providerId } : {}),
    ...(account.accountId ? { accountId: account.accountId } : {}),
    ...(account.providerName ? { providerName: account.providerName } : {}),
    ...(account.accountName ? { accountName: account.accountName } : {}),
    model: effectiveModel,
    ...(effort !== 'default' ? { effort } : {})
  })

  const runChoice = async (
    actionKey: string,
    choice: BotWorkerQuotaFallbackChoice,
    label: string
  ): Promise<void> => {
    if (locked || !choice.model) {
      return
    }
    setBusy(actionKey)
    setError(null)
    await (async () => {
      try {
        await onConfirm(choice)
        setSaved({ choice, label })
      } catch (cause: unknown) {
        setError(botErrorMessage(cause))
      }
    })().finally(() => {
      setBusy(null)
    })
  }

  const confirmFree = async (): Promise<void> => {
    if (!activeAccount || !effectiveModel) {
      return
    }
    const modelLabel = activeModel?.label ?? effectiveModel
    const effortLabel =
      effort === 'default'
        ? null
        : (effortOptions.find((option) => option.value === effort)?.label ?? effort)
    const label = [
      quotaFallbackAgentLabel(activeAccount.agent),
      activeAccount.providerName,
      modelLabel,
      effortLabel
    ]
      .filter(Boolean)
      .join(' · ')
    await runChoice('free', buildChoice(activeAccount), label)
  }

  const runQuick = async (candidate: WorkerQuotaSwitchCandidate): Promise<void> => {
    const account = catalog.engines
      .find((engine) => engine.agent === candidate.agent)
      ?.accounts.find((entry) => entry.key === candidate.key)
    const model = account?.models.find((entry) => entry.id === candidate.model)
    const effortOption = model?.efforts.find((entry) => entry.value === candidate.effort)
    const label = [
      quotaFallbackAgentLabel(candidate.agent),
      candidate.providerName,
      model?.label ?? candidate.model,
      effortOption?.label ?? candidate.effort
    ]
      .filter(Boolean)
      .join(' · ')
    await runChoice(`quick:${candidate.key}`, workerQuotaSwitchChoice(candidate), label)
  }

  const runSecondary = async (action: 'wait' | 'stop'): Promise<void> => {
    if (locked) {
      return
    }
    setBusy(action)
    setError(null)
    await (async () => {
      try {
        if (action === 'wait') {
          const result = await onWait?.(block)
          setWaitOutcome(
            result && typeof result === 'object' && 'scheduled' in result
              ? {
                  scheduled: result.scheduled !== false,
                  ...(typeof result.resetsAt === 'number' ? { resetsAt: result.resetsAt } : {})
                }
              : { scheduled: true }
          )
        } else {
          await onStop?.(block)
        }
        setCompleted(action)
      } catch (cause: unknown) {
        setError(botErrorMessage(cause))
      }
    })().finally(() => {
      setBusy(null)
    })
  }

  const dismiss = (): void => {
    setDismissed(true)
    onDismiss?.(block.id)
  }

  const modelLabel = activeModel?.label ?? effectiveModel
  const effortLabel =
    effort === 'default'
      ? t('modelRoute.defaultEffort', 'Default')
      : (effortOptions.find((option) => option.value === effort)?.label ?? effort)
  const preview = [
    activeAccount?.providerName ?? (block.agent ? quotaFallbackAgentLabel(block.agent) : null),
    modelLabel || null,
    effort !== 'default' ? effortLabel : null
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <article
      data-bot-quota-fallback={block.id}
      data-worker-quota-switch-card=""
      aria-label={t('bots.quotaSwitch.card', 'Quota switch for {{task}}', {
        task: block.taskTitle
      })}
      className={cn(
        'mx-1 overflow-hidden rounded-xl border bg-card shadow-xs',
        saved || completed ? 'border-status-success-border' : 'border-status-warning-border',
        className
      )}
    >
      <BotWorkerQuotaFallbackHeader
        confirmed={saved !== null}
        resetLabel={
          saved
            ? t('bots.quotaFallback.running', 'Running')
            : completed === 'wait'
              ? waitOutcome?.scheduled === false
                ? t('bots.quotaFallback.waiting', 'Needs you')
                : t('bots.quotaSwitch.waitingForReset', 'Waiting for reset')
              : completed === 'stop'
                ? t('bots.quotaSwitch.stopped', 'Stopped')
                : resetLabel
        }
        agentLabel={providerLabel}
      />
      <BotWorkerQuotaFallbackContext block={block} />
      {saved ? (
        <WorkerQuotaSwitchCardStatus kind="saved" label={saved.label} />
      ) : completed ? (
        <WorkerQuotaSwitchCardStatus kind={completed} waitOutcome={waitOutcome} />
      ) : (
        <div className="flex flex-col gap-3 p-3">
          <WorkerQuotaSwitchQuickList
            candidates={quickCandidates}
            loading={catalog.loading}
            busyKey={busy}
            locked={locked}
            onPick={(candidate) => void runQuick(candidate)}
          />
          <div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-quota-free-toggle=""
              aria-expanded={expanded}
              disabled={locked}
              onClick={() => {
                setExpanded((value) => !value)
                setError(null)
              }}
            >
              <ChevronDown
                className={cn('size-3.5 transition-transform', expanded && 'rotate-180')}
                aria-hidden
              />
              {t('bots.quotaSwitch.freeToggle', 'Choose another provider / account / model…')}
            </Button>
          </div>
          {expanded ? (
            <WorkerQuotaSwitchFreePicker
              engines={orderedEngines}
              engine={activeEngine}
              account={activeAccount}
              models={models}
              model={activeModel}
              effortOptions={effortOptions}
              effort={effort}
              manualModel={manualModel}
              preview={preview}
              locked={locked}
              busy={busy === 'free'}
              loading={catalog.loading}
              onEngineChange={(next) => {
                const engine = orderedEngines.find((entry) => entry.agent === next)
                setEngineAgent(next)
                setAccountKey(preferredAccount(engine, block)?.key ?? null)
                setModelChoice(null)
                setEffortChoice(null)
                setError(null)
              }}
              onAccountChange={(next) => {
                setAccountKey(next)
                setModelChoice(null)
                setEffortChoice(null)
                setError(null)
              }}
              onModelChange={(next) => {
                setModelChoice(next)
                setEffortChoice(null)
                setError(null)
              }}
              onEffortChange={(next) => {
                setEffortChoice(next)
                setError(null)
              }}
              onManualModelChange={(next) => {
                setManualModel(next)
                setError(null)
              }}
              onConfirm={() => void confirmFree()}
            />
          ) : null}
        </div>
      )}
      {error ? (
        <p role="alert" className="px-3 pb-2.5 text-xs text-destructive">
          {error}
        </p>
      ) : null}
      {saved || completed ? null : (
        <WorkerQuotaSwitchSecondaryActions
          locked={locked}
          busy={busy === 'wait' || busy === 'stop' ? busy : null}
          onWait={onWait ? () => void runSecondary('wait') : undefined}
          onStop={onStop ? () => void runSecondary('stop') : undefined}
          onDismiss={onDismiss ? dismiss : undefined}
        />
      )}
      {completed ? (
        <div className="flex justify-end border-t border-border bg-muted/40 px-3 py-2">
          {onDismiss ? (
            <Button type="button" variant="outline" size="sm" onClick={dismiss}>
              {t('common.close', 'Close')}
            </Button>
          ) : null}
        </div>
      ) : null}
    </article>
  )
}
