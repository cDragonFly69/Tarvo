import { useMemo, useState } from 'react'
import { ArrowLeft, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import {
  normalizeModelPricingKey,
  resolveModelPricing
} from '../../../../../shared/agent-usage/session-pricing/default-model-pricing'
import {
  removeCustomModelPricing,
  resetCustomModelPricing,
  upsertCustomModelPricing
} from '../../../../../shared/agent-usage/session-pricing/custom-model-pricing-storage'
import { useCustomModelPricing } from './use-custom-model-pricing'

type ModelPricingEditorProps = {
  /** Models seen in the current session, offered as quick-fill chips. */
  sessionModels?: readonly string[]
  /** When provided, renders a compact back button to return to the session summary view. */
  onBack?: () => void
  compact?: boolean
  className?: string
}

function parseNonNegativeRate(raw: string): number | null {
  const trimmed = raw.trim()
  if (!trimmed) {
    return null
  }
  const value = Number(trimmed)
  if (!Number.isFinite(value) || value < 0) {
    return null
  }
  return value
}

export function ModelPricingEditor({
  sessionModels,
  onBack,
  compact = false,
  className
}: ModelPricingEditorProps): React.JSX.Element {
  const t = useTranslate()
  const customPricing = useCustomModelPricing()

  const [modelName, setModelName] = useState('')
  const [inputRate, setInputRate] = useState('')
  const [cachedRate, setCachedRate] = useState('')
  const [outputRate, setOutputRate] = useState('')
  const [error, setError] = useState<string | null>(null)

  const customEntries = useMemo(
    () => Object.entries(customPricing).sort(([a], [b]) => a.localeCompare(b)),
    [customPricing]
  )

  const quickFillModels = useMemo(() => {
    if (!sessionModels || sessionModels.length === 0) {
      return []
    }
    const seen = new Set<string>()
    const result: string[] = []
    for (const model of sessionModels) {
      const normalized = normalizeModelPricingKey(model)
      if (!normalized || normalized === 'unknown' || seen.has(normalized)) {
        continue
      }
      seen.add(normalized)
      result.push(model)
    }
    return result
  }, [sessionModels])

  const prefillModel = (model: string): void => {
    setError(null)
    setModelName(model)
    const resolved = resolveModelPricing(model, customPricing)
    if (resolved) {
      setInputRate(String(resolved.pricing.input))
      setCachedRate(String(resolved.pricing.cachedInput))
      setOutputRate(String(resolved.pricing.output))
    } else {
      setInputRate('')
      setCachedRate('0')
      setOutputRate('')
    }
  }

  const handleSave = (event: React.FormEvent): void => {
    event.preventDefault()
    const normalized = normalizeModelPricingKey(modelName)
    if (!normalized) {
      setError(t('components.stats.modelPricing.invalidModel', 'Enter a valid model name.'))
      return
    }
    const parsedInput = parseNonNegativeRate(inputRate)
    const parsedCached = cachedRate.trim() === '' ? 0 : parseNonNegativeRate(cachedRate)
    const parsedOutput = parseNonNegativeRate(outputRate)

    if (parsedInput === null || parsedCached === null || parsedOutput === null) {
      setError(
        t(
          'components.stats.modelPricing.invalidRates',
          'Rates must be non-negative numbers ($ / 1M tokens).'
        )
      )
      return
    }

    upsertCustomModelPricing(normalized, {
      input: parsedInput,
      cachedInput: parsedCached,
      output: parsedOutput
    })
    setError(null)
    setModelName('')
    setInputRate('')
    setCachedRate('')
    setOutputRate('')
  }

  return (
    <div
      data-model-pricing-editor=""
      className={cn('flex flex-col gap-3 text-xs text-foreground', className)}
    >
      <div className="flex items-center justify-between gap-2 border-b border-border pb-2">
        <div className="flex min-w-0 items-center gap-1.5">
          {onBack ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="size-6 shrink-0"
              onClick={onBack}
              aria-label={t('components.stats.modelPricing.back', 'Back to session usage')}
            >
              <ArrowLeft className="size-3.5" />
            </Button>
          ) : null}
          <span className="truncate font-medium">
            {t('components.stats.modelPricing.title', 'Custom model pricing')}
          </span>
        </div>
        {customEntries.length > 0 ? (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="h-6 shrink-0 gap-1 px-1.5 text-2xs text-muted-foreground hover:text-foreground"
            onClick={() => {
              resetCustomModelPricing()
              setError(null)
            }}
          >
            <RotateCcw className="size-3" />
            <span>{t('components.stats.modelPricing.resetAll', 'Reset defaults')}</span>
          </Button>
        ) : null}
      </div>

      <p className="text-2xs leading-relaxed text-muted-foreground">
        {t(
          'components.stats.modelPricing.subtitle',
          'Override USD per 1M tokens for specific models. Takes effect immediately for session estimates.'
        )}
      </p>

      {quickFillModels.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1">
          <span className="text-2xs text-muted-foreground">
            {t('components.stats.modelPricing.sessionModels', 'In session:')}
          </span>
          {quickFillModels.map((model) => (
            <button
              key={model}
              type="button"
              onClick={() => prefillModel(model)}
              className="max-w-full truncate rounded-md border border-border bg-muted/50 px-1.5 py-0.5 font-mono text-2xs text-foreground transition-colors hover:bg-accent"
            >
              {model}
            </button>
          ))}
        </div>
      ) : null}

      <form
        onSubmit={handleSave}
        className="space-y-2 rounded-lg border border-border bg-muted/20 p-2.5"
      >
        <div>
          <label
            className="mb-1 block text-2xs text-muted-foreground"
            htmlFor="custom-pricing-model"
          >
            {t('components.stats.modelPricing.modelLabel', 'Model ID')}
          </label>
          <Input
            id="custom-pricing-model"
            value={modelName}
            onChange={(event) => setModelName(event.target.value)}
            placeholder={t(
              'components.stats.modelPricing.modelPlaceholder',
              'e.g. deepseek-chat or claude-sonnet-4-5'
            )}
            className="h-7 font-mono text-xs"
          />
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          <div>
            <label
              className="mb-1 block truncate text-2xs text-muted-foreground"
              htmlFor="custom-pricing-input"
            >
              {t('components.stats.modelPricing.inputRate', 'Input ($/1M)')}
            </label>
            <Input
              id="custom-pricing-input"
              type="number"
              min="0"
              step="any"
              value={inputRate}
              onChange={(event) => setInputRate(event.target.value)}
              placeholder="3.0"
              className="h-7 font-mono text-xs tabular-nums"
            />
          </div>
          <div>
            <label
              className="mb-1 block truncate text-2xs text-muted-foreground"
              htmlFor="custom-pricing-cached"
            >
              {t('components.stats.modelPricing.cachedRate', 'Cached ($/1M)')}
            </label>
            <Input
              id="custom-pricing-cached"
              type="number"
              min="0"
              step="any"
              value={cachedRate}
              onChange={(event) => setCachedRate(event.target.value)}
              placeholder="0.3"
              className="h-7 font-mono text-xs tabular-nums"
            />
          </div>
          <div>
            <label
              className="mb-1 block truncate text-2xs text-muted-foreground"
              htmlFor="custom-pricing-output"
            >
              {t('components.stats.modelPricing.outputRate', 'Output ($/1M)')}
            </label>
            <Input
              id="custom-pricing-output"
              type="number"
              min="0"
              step="any"
              value={outputRate}
              onChange={(event) => setOutputRate(event.target.value)}
              placeholder="15.0"
              className="h-7 font-mono text-xs tabular-nums"
            />
          </div>
        </div>

        {error ? <p className="text-2xs text-destructive">{error}</p> : null}

        <div className="flex justify-end">
          <Button type="submit" size="xs" className="h-7 gap-1 px-2.5 text-xs">
            <Plus className="size-3.5" />
            <span>{t('components.stats.modelPricing.save', 'Save rate')}</span>
          </Button>
        </div>
      </form>

      {customEntries.length > 0 ? (
        <div
          className={cn(
            'space-y-1',
            compact ? 'max-h-36 overflow-y-auto scrollbar-sleek pr-0.5' : ''
          )}
        >
          {customEntries.map(([key, rates]) => (
            <div
              key={key}
              data-custom-pricing-row={key}
              className="flex items-center justify-between gap-2 rounded-md border border-border/70 bg-background/60 px-2 py-1.5"
            >
              <div className="min-w-0 flex-1">
                <div className="truncate font-mono text-2xs font-medium text-foreground">{key}</div>
                <div className="truncate font-mono text-2xs text-muted-foreground tabular-nums">
                  ${rates.input} / ${rates.cachedInput} / ${rates.output}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-0.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  className="size-6 text-muted-foreground hover:text-foreground"
                  onClick={() => prefillModel(key)}
                  aria-label={t('components.stats.modelPricing.editModel', 'Edit {{model}}', {
                    model: key
                  })}
                >
                  <Pencil className="size-3" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  className="size-6 text-muted-foreground hover:text-destructive"
                  onClick={() => removeCustomModelPricing(key)}
                  aria-label={t('components.stats.modelPricing.removeModel', 'Remove {{model}}', {
                    model: key
                  })}
                >
                  <Trash2 className="size-3" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="py-1 text-center text-2xs text-muted-foreground">
          {t(
            'components.stats.modelPricing.empty',
            'No custom overrides yet. Built-in reference rates are active.'
          )}
        </p>
      )}
    </div>
  )
}
