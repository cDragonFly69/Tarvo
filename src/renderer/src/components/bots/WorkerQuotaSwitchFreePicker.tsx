// Free selection of any configured provider, account, registered model and reasoning level.
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { QuotaFallbackOption } from './bot-worker-quota-fallback-options'
import type {
  WorkerQuotaSwitchAccountOption,
  WorkerQuotaSwitchEngineOption,
  WorkerQuotaSwitchModelOption
} from './worker-quota-switch-catalog'

const FIELD = 'flex min-w-0 flex-col gap-1'
const FIELD_LABEL = 'flex items-center justify-between text-2xs font-medium text-muted-foreground'

export function WorkerQuotaSwitchFreePicker({
  engines,
  engine,
  account,
  models,
  model,
  effortOptions,
  effort,
  manualModel,
  preview,
  locked,
  busy,
  loading,
  onEngineChange,
  onAccountChange,
  onModelChange,
  onEffortChange,
  onManualModelChange,
  onConfirm
}: {
  engines: readonly WorkerQuotaSwitchEngineOption[]
  engine: WorkerQuotaSwitchEngineOption | undefined
  account: WorkerQuotaSwitchAccountOption | undefined
  models: readonly WorkerQuotaSwitchModelOption[]
  model: WorkerQuotaSwitchModelOption | undefined
  effortOptions: readonly QuotaFallbackOption[]
  effort: string
  manualModel: string
  preview: string
  locked: boolean
  busy: boolean
  loading: boolean
  onEngineChange: (agent: string) => void
  onAccountChange: (key: string) => void
  onModelChange: (id: string) => void
  onEffortChange: (value: string) => void
  onManualModelChange: (value: string) => void
  onConfirm: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const effectiveModel = models.length > 0 ? (model?.id ?? '') : manualModel.trim()
  return (
    <section
      data-worker-quota-switch-free=""
      aria-label={t('bots.quotaSwitch.freeSection', 'Choose another route')}
      className="flex flex-col gap-3 rounded-lg border border-border bg-muted/30 p-2.5"
    >
      <div className="grid grid-cols-1 gap-3 @min-[520px]:grid-cols-2">
        <div className={FIELD}>
          <span className={FIELD_LABEL}>
            <span>{t('bots.quotaSwitch.provider', 'Provider')}</span>
          </span>
          <Select value={engine?.agent ?? ''} disabled={locked} onValueChange={onEngineChange}>
            <SelectTrigger
              className="w-full"
              aria-label={t('bots.quotaSwitch.provider', 'Provider')}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {engines.map((entry) => (
                <SelectItem key={entry.agent} value={entry.agent}>
                  {entry.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className={FIELD}>
          <span className={FIELD_LABEL}>
            <span>{t('bots.quotaSwitch.account', 'Account / API provider')}</span>
          </span>
          <Select
            value={account?.key ?? ''}
            disabled={locked || !engine}
            onValueChange={onAccountChange}
          >
            <SelectTrigger
              className="w-full"
              aria-label={t('bots.quotaSwitch.account', 'Account / API provider')}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(engine?.accounts ?? []).map((entry) => (
                <SelectItem key={entry.key} value={entry.key} disabled={entry.exhausted}>
                  {[
                    entry.providerName,
                    entry.accountName && entry.accountName !== entry.providerName
                      ? entry.accountName
                      : null,
                    entry.exhausted
                      ? t('bots.quotaSwitch.exhausted', 'Quota reached')
                      : entry.remainingPercent !== null
                        ? `${entry.remainingPercent}%`
                        : null
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className={FIELD}>
          <span className={FIELD_LABEL}>
            <span>{t('bots.quotaFallback.model', 'Model')}</span>
          </span>
          {models.length > 0 ? (
            <Select value={model?.id ?? ''} disabled={locked} onValueChange={onModelChange}>
              <SelectTrigger className="w-full" aria-label={t('bots.quotaFallback.model', 'Model')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {models.map((entry) => (
                  <SelectItem key={entry.id} value={entry.id}>
                    {entry.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <Input
              density="compact"
              value={manualModel}
              disabled={locked}
              aria-label={t('bots.quotaFallback.model', 'Model')}
              placeholder={t('bots.quotaSwitch.modelPlaceholder', 'Model id')}
              onChange={(event) => onManualModelChange(event.target.value)}
            />
          )}
        </div>
        <div className={FIELD}>
          <span className={FIELD_LABEL}>
            <span>{t('bots.quotaFallback.chooseEffort', '3. Reasoning level')}</span>
          </span>
          {effortOptions.length > 0 ? (
            <div
              role="radiogroup"
              aria-label={t('bots.quotaFallback.effort', 'Reasoning level')}
              className="flex w-full gap-0.5 rounded-md border border-border bg-muted p-0.5"
            >
              {effortOptions.map((option) => {
                const active = option.value === effort
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    disabled={locked}
                    onClick={() => onEffortChange(option.value)}
                    className={cn(
                      'flex-1 rounded-sm px-1.5 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed',
                      active
                        ? 'bg-background text-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {option.label}
                  </button>
                )
              })}
            </div>
          ) : (
            <span className="text-2xs text-muted-foreground">
              {t('modelRoute.defaultEffort', 'Default')}
            </span>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 text-2xs text-muted-foreground">
          {t('bots.quotaFallback.preview', 'Will dispatch to:')}{' '}
          <code className="break-all font-mono text-xs font-medium text-foreground">
            {preview || '—'}
          </code>
        </div>
        <Button
          type="button"
          size="sm"
          disabled={locked || !effectiveModel || Boolean(account?.exhausted) || loading}
          onClick={onConfirm}
        >
          {busy ? <Loader2 className="size-3 animate-spin" aria-hidden /> : null}
          {busy
            ? t('bots.quotaFallback.dispatching', 'Dispatching…')
            : t('bots.quotaSwitch.confirmHandover', 'Confirm handover')}
        </Button>
      </div>
      {account?.remainingPercent !== null &&
      account?.remainingPercent !== undefined &&
      account.quota.length > 0 ? (
        <span className="text-2xs text-muted-foreground tabular-nums">
          {t('bots.quotaFallback.remaining', 'Remaining: {{quota}}', {
            quota: account.quota
              .map((item) => `${item.label} ${item.remainingPercent}%`)
              .join(' · ')
          })}
        </span>
      ) : null}
    </section>
  )
}
