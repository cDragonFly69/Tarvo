// A Needs-You confirmation card for a bot worker stopped on quota: the blocked task and original
// configuration, a provider/account list with remaining quota, model and effort picks, and the
// structured selection that continues the worker on the new configuration.
import { useState } from 'react'
import { Check } from 'lucide-react'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { useCcSwitchProviders } from '@/hooks/use-cc-switch-providers'
import { useOfficialModelCatalog } from '@/hooks/use-cc-switch-model-catalog'
import { useNow } from '@/lib/window-activity/use-now'
import { cn } from '@/lib/class-names'
import type { CcSwitchApp } from '../../../../shared/cc-switch/cc-switch-types'
import type {
  BotWorkerQuotaFallbackBlock,
  BotWorkerQuotaFallbackChoice
} from '../../../../shared/bots/bot-worker-quota-fallback'
import {
  formatProviderSourceQuotaNumbers,
  resolveProviderSourceRateLimits,
  type ProviderSourceQuotaNumber
} from '../native-chat/session/options/controls/provider-source-account-quota'
import { clientModelBrand } from '../native-chat/session/options/controls/native-chat-model-brand'
import {
  defaultQuotaFallbackEffort,
  orderQuotaFallbackProviders,
  quotaFallbackAccountId,
  quotaFallbackAgentLabel,
  quotaFallbackEffortOptions,
  quotaFallbackModelOptions,
  type QuotaFallbackProviderEntry
} from './bot-worker-quota-fallback-options'
import {
  BotWorkerQuotaFallbackContext,
  BotWorkerQuotaFallbackFooter,
  BotWorkerQuotaFallbackHeader
} from './BotWorkerQuotaFallbackChrome'
import {
  BotWorkerQuotaFallbackProviderList,
  quotaRemainingText,
  type QuotaFallbackProviderStatus
} from './BotWorkerQuotaFallbackProviderList'
import { botErrorMessage } from './bot-presentation'

const FIELD = 'flex min-w-0 flex-col gap-1'
const FIELD_LABEL = 'flex items-center justify-between text-2xs font-medium text-muted-foreground'

function resetCountdown(resetsAt: number, now: number): string {
  const minutes = Math.max(0, Math.floor((resetsAt - now) / 60_000))
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return hours > 0 ? `${hours}h ${rest}m` : `${rest}m`
}

export function BotWorkerQuotaFallbackCard({
  block,
  onConfirm,
  onDismiss
}: {
  block: BotWorkerQuotaFallbackBlock
  /** Sends the picked configuration to the bot; resolves once the bot is told to continue. */
  onConfirm: (choice: BotWorkerQuotaFallbackChoice) => void | Promise<void>
  onDismiss?: (blockId: string) => void
}): React.JSX.Element | null {
  const t = useTranslate()
  const rateLimits = useAppStore((state) => state.rateLimits)
  const settings = useAppStore((state) => state.settings)
  const now = useNow(60_000)
  const claudeCatalog = useCcSwitchProviders('claude')
  const codexCatalog = useCcSwitchProviders('codex')
  const antigravityCatalog = useCcSwitchProviders('antigravity')
  const [dismissed, setDismissed] = useState(false)
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [modelChoice, setModelChoice] = useState<string | null>(null)
  const [effortChoice, setEffortChoice] = useState<string | null>(null)
  const [manualModel, setManualModel] = useState(() => block.model ?? '')
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState<BotWorkerQuotaFallbackChoice | null>(null)
  const [error, setError] = useState<string | null>(null)

  const entries: QuotaFallbackProviderEntry[] = [
    ...orderQuotaFallbackProviders(codexCatalog.providers).map((provider) => ({
      key: `codex:${provider.id}`,
      app: 'codex' as const,
      provider
    })),
    ...orderQuotaFallbackProviders(claudeCatalog.providers).map((provider) => ({
      key: `claude:${provider.id}`,
      app: 'claude' as const,
      provider
    })),
    ...orderQuotaFallbackProviders(antigravityCatalog.providers).map((provider) => ({
      key: `antigravity:${provider.id}`,
      app: 'antigravity' as const,
      provider
    }))
  ]
  const quotaFor = (
    app: CcSwitchApp,
    provider: QuotaFallbackProviderEntry['provider']
  ): ProviderSourceQuotaNumber[] =>
    formatProviderSourceQuotaNumbers(
      resolveProviderSourceRateLimits({ app, provider, rateLimits, settings }),
      t
    )
  const statusOf = (entry: QuotaFallbackProviderEntry): QuotaFallbackProviderStatus => {
    const quota = quotaFor(entry.app, entry.provider)
    const remaining =
      quota.length > 0 ? Math.min(...quota.map((item) => item.remainingPercent)) : null
    return {
      quota,
      remaining,
      exhausted: remaining !== null && remaining <= 0,
      api: entry.provider.subscription !== true
    }
  }
  const fallbackEntry =
    entries.find(
      (entry) => !statusOf(entry).exhausted && entry.app === block.agent && entry.provider.current
    ) ??
    entries.find((entry) => !statusOf(entry).exhausted) ??
    entries[0]
  const selectedEntry = entries.find((entry) => entry.key === selectedKey) ?? fallbackEntry
  const selectedStatus = selectedEntry ? statusOf(selectedEntry) : null
  const selectedApp: CcSwitchApp | undefined = selectedEntry?.app
  const agent = selectedApp ?? block.agent
  const official = useOfficialModelCatalog(
    selectedApp,
    selectedApp ? clientModelBrand(selectedApp) : undefined
  )
  const provider = selectedEntry?.provider
  const modelOptions = quotaFallbackModelOptions(
    agent,
    provider,
    block.model,
    provider && provider.models.length === 0 ? official.models : []
  )
  const sameOriginal = agent === block.agent
  const model =
    modelOptions.find((option) => option.value === modelChoice)?.value ??
    (sameOriginal && block.model
      ? modelOptions.find((option) => option.value === block.model)?.value
      : undefined) ??
    modelOptions[0]?.value ??
    ''
  const effectiveModel = modelOptions.length > 0 ? model : manualModel.trim()
  const effortOptions = quotaFallbackEffortOptions(
    agent,
    provider,
    effectiveModel,
    sameOriginal && effectiveModel === block.model ? block.effort : null
  )
  const effort =
    effortChoice && effortOptions.some((option) => option.value === effortChoice)
      ? effortChoice
      : defaultQuotaFallbackEffort(
          agent,
          effectiveModel,
          { agent: block.agent, model: block.model, effort: block.effort },
          effortOptions
        )
  const locked = busy || saved !== null
  const catalogLoading = claudeCatalog.loading || codexCatalog.loading || antigravityCatalog.loading
  const catalogError = [claudeCatalog.error, codexCatalog.error, antigravityCatalog.error]
    .filter(Boolean)
    .join('\n')
  const changeEntry = (entry: QuotaFallbackProviderEntry): void => {
    setSelectedKey(entry.key)
    setModelChoice(null)
    setEffortChoice(null)
    setManualModel(entry.app === block.agent ? (block.model ?? '') : '')
    setError(null)
  }
  const dismiss = (): void => {
    setDismissed(true)
    onDismiss?.(block.id)
  }
  const buildChoice = (): BotWorkerQuotaFallbackChoice => {
    const accountId =
      selectedEntry?.app && selectedEntry.provider.id
        ? quotaFallbackAccountId(selectedEntry.provider.id)
        : undefined
    return {
      agent,
      ...(selectedEntry ? { providerId: selectedEntry.provider.id } : {}),
      ...(selectedEntry ? { providerName: selectedEntry.provider.name } : {}),
      ...(accountId ? { accountId } : {}),
      ...(selectedEntry?.provider.subscription ? { accountName: selectedEntry.provider.name } : {}),
      model: effectiveModel,
      ...(effort !== 'default' ? { effort } : {})
    }
  }
  const confirm = async (): Promise<void> => {
    if (locked || !effectiveModel || selectedStatus?.exhausted) {
      return
    }
    const choice = buildChoice()
    setBusy(true)
    setError(null)
    try {
      await onConfirm(choice)
      setSaved(choice)
    } catch (cause: unknown) {
      setError(botErrorMessage(cause))
    } finally {
      setBusy(false)
    }
  }
  if (dismissed) {
    return null
  }
  const confirmed = saved !== null
  const modelLabel =
    modelOptions.find((option) => option.value === effectiveModel)?.label ?? effectiveModel
  const effortLabel =
    effort === 'default'
      ? t('modelRoute.defaultEffort', 'Default')
      : (effortOptions.find((option) => option.value === effort)?.label ?? effort)
  const preview = [
    selectedEntry?.provider.name ?? (block.agent ? quotaFallbackAgentLabel(block.agent) : null),
    modelLabel || null,
    effort !== 'default' ? effortLabel : null
  ]
    .filter(Boolean)
    .join(' · ')
  const savedConfig = saved
    ? [
        quotaFallbackAgentLabel(saved.agent),
        saved.providerName ?? saved.providerId,
        modelOptions.find((option) => option.value === saved.model)?.label ?? saved.model,
        saved.effort
          ? (effortOptions.find((option) => option.value === saved.effort)?.label ?? saved.effort)
          : undefined
      ]
        .filter(Boolean)
        .join(' · ')
    : null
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
  return (
    <article
      data-bot-quota-fallback={block.id}
      aria-label={t('bots.quotaFallback.card', 'Quota fallback for {{task}}', {
        task: block.taskTitle
      })}
      className={cn(
        'mx-1 overflow-hidden rounded-xl border bg-card shadow-xs',
        confirmed ? 'border-status-success-border' : 'border-status-warning-border'
      )}
    >
      <BotWorkerQuotaFallbackHeader confirmed={confirmed} resetLabel={resetLabel} />
      <BotWorkerQuotaFallbackContext block={block} />
      {confirmed && savedConfig ? (
        <div role="status" className="flex items-center gap-2 px-3 py-2.5 text-xs text-foreground">
          <Check className="size-3.5 shrink-0 text-status-success" aria-hidden />
          <span className="min-w-0">
            {t(
              'bots.quotaFallback.confirmedText',
              'Switched to {{config}}. The bot is continuing the task.',
              { config: savedConfig }
            )}
          </span>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 px-3 py-3 @min-[520px]:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
            <div className={FIELD}>
              <span className={FIELD_LABEL}>
                <span>
                  {t('bots.quotaFallback.chooseProvider', '1. Choose provider / account')}
                </span>
              </span>
              <BotWorkerQuotaFallbackProviderList
                entries={entries}
                selectedKey={selectedEntry?.key ?? null}
                locked={locked}
                loading={catalogLoading}
                error={catalogError}
                blockAgent={block.agent}
                statusOf={statusOf}
                onSelect={changeEntry}
              />
              {selectedStatus && selectedStatus.quota.length > 0 ? (
                <span className="text-2xs text-muted-foreground tabular-nums">
                  {t('bots.quotaFallback.remaining', 'Remaining: {{quota}}', {
                    quota: quotaRemainingText(selectedStatus.quota)
                  })}
                </span>
              ) : null}
            </div>
            <div className="flex min-w-0 flex-col gap-3">
              <div className={FIELD}>
                <span className={FIELD_LABEL}>
                  <span>{t('bots.quotaFallback.chooseModel', '2. Choose model')}</span>
                </span>
                {modelOptions.length > 0 ? (
                  <Select
                    value={model}
                    onValueChange={(next) => {
                      setModelChoice(next)
                      setEffortChoice(null)
                      setError(null)
                    }}
                    disabled={locked}
                  >
                    <SelectTrigger
                      className="w-full"
                      aria-label={t('bots.quotaFallback.model', 'Model')}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {modelOptions.map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                          {option.label}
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
                    onChange={(event) => {
                      setManualModel(event.target.value)
                      setError(null)
                    }}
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
                          onClick={() => {
                            setEffortChoice(option.value)
                            setError(null)
                          }}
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
          </div>
          <BotWorkerQuotaFallbackFooter
            preview={preview}
            locked={locked}
            busy={busy}
            confirmDisabled={!effectiveModel || Boolean(selectedStatus?.exhausted)}
            onDismiss={dismiss}
            onConfirm={() => void confirm()}
          />
        </>
      )}
      {error ? (
        <p role="alert" className="px-3 pb-2.5 text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </article>
  )
}
