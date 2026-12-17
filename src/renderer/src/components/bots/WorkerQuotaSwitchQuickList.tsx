// One-click backup route recommendations with provider icons and live quota badges.
import { ArrowRight, Loader2 } from 'lucide-react'
import { AgentTypeIcon } from '@/components/agent/icons/agent-type-icon'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { WorkerQuotaSwitchCandidate } from '../../../../shared/bots/worker-quota-switch'
import { quotaFallbackAgentLabel } from './bot-worker-quota-fallback-options'

function quickLabel(candidate: WorkerQuotaSwitchCandidate): string {
  return `${candidate.providerName} · ${candidate.model}`
}

export function WorkerQuotaSwitchQuickList({
  candidates,
  loading,
  busyKey,
  locked,
  onPick
}: {
  candidates: readonly WorkerQuotaSwitchCandidate[]
  loading: boolean
  busyKey: string | null
  locked: boolean
  onPick: (candidate: WorkerQuotaSwitchCandidate) => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <section aria-label={t('bots.quotaSwitch.quickSection', 'Recommended switches')}>
      <div className="mb-1.5 flex items-center justify-between text-2xs font-medium text-muted-foreground">
        <span>{t('bots.quotaSwitch.quickTitle', 'Quick recommendations')}</span>
        {loading ? (
          <span role="status" className="flex items-center gap-1">
            <Loader2 className="size-3 animate-spin" aria-hidden />
            {t('bots.quotaFallback.loadingProviders', 'Loading providers…')}
          </span>
        ) : null}
      </div>
      {candidates.length > 0 ? (
        <div className="grid grid-cols-1 gap-1.5 @min-[520px]:grid-cols-2">
          {candidates.map((candidate) => {
            const active = busyKey === `quick:${candidate.key}`
            return (
              <button
                key={candidate.key}
                type="button"
                data-quota-quick-candidate={candidate.key}
                disabled={locked}
                onClick={() => onPick(candidate)}
                aria-label={t('bots.quotaSwitch.quickAction', 'Switch to {{config}}', {
                  config: quickLabel(candidate)
                })}
                className="flex w-full min-w-0 items-center justify-between gap-2 rounded-md border border-border bg-background px-2 py-1.5 text-left text-xs text-foreground transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-60"
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <AgentTypeIcon agentType={candidate.agent} size={14} />
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{candidate.providerName}</span>
                    <span className="block truncate text-2xs text-muted-foreground">
                      {quotaFallbackAgentLabel(candidate.agent)} · {candidate.model}
                    </span>
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-1.5">
                  {candidate.quota.map((badge) => (
                    <span
                      key={`${badge.label}:${badge.remainingPercent}`}
                      data-quota-badge=""
                      className={cn(
                        'rounded-full px-1.5 py-px text-2xs font-semibold tabular-nums',
                        badge.remainingPercent <= 15 ? 'text-destructive' : 'text-status-success'
                      )}
                    >
                      {badge.label} {badge.remainingPercent}%
                    </span>
                  ))}
                  {active ? (
                    <Loader2 className="size-3 animate-spin" aria-hidden />
                  ) : (
                    <ArrowRight className="size-3 text-muted-foreground" aria-hidden />
                  )}
                </span>
              </button>
            )
          })}
        </div>
      ) : !loading ? (
        <p className="text-2xs text-muted-foreground">
          {t(
            'bots.quotaSwitch.noQuickCandidates',
            'No ready backup account was reported. Pick any provider, account, model and reasoning level below.'
          )}
        </p>
      ) : null}
    </section>
  )
}
