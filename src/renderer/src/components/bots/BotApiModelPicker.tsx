import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useTranslate } from '@/i18n/use-translate'
import { useCcSwitchProviders } from '@/hooks/use-cc-switch-providers'
import { NativeChatModelRoutePicker } from '@/components/native-chat/session/options/controls/NativeChatModelRoutePicker'
import { nativeChatRouteModelChoices } from '@/components/native-chat/session/options/controls/native-chat-route-model-choices'
import { sayNativeChatSessionOptionTranslated as say } from '@/components/native-chat/session/options/controls/native-chat-session-option-labels-text'
import { orderEffortLevels } from '../../../../shared/agent-session/options/view/effort-level-order'
import { nativeChatSessionChoiceLabel } from '../../../../shared/native-chat/input/session-options/native-chat-session-option-labels'
import type { CcSwitchApp, CcSwitchProvider } from '../../../../shared/cc-switch/cc-switch-types'
import type { BotAgentSetup } from './BotAgentLaunchPicker'

export function BotApiModelPicker({
  app,
  value,
  choices,
  disabled,
  onOpenChange,
  onChange
}: {
  app: CcSwitchApp
  value: BotAgentSetup
  choices: readonly { value: string; label: string }[]
  disabled?: boolean
  onOpenChange: (open: boolean) => void
  onChange: (setup: BotAgentSetup) => void | Promise<void>
}): React.JSX.Element {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const catalog = useCcSwitchProviders(app)
  const route = value.launch?.ccSwitch
  const provider = catalog.providers.find((entry) => entry.id === route?.providerId)
  const levels = orderEffortLevels(
    (provider?.models.find((entry) => entry.id === route?.model)?.reasoningLevels ?? []).map(
      (level) => ({
        value: level,
        label: nativeChatSessionChoiceLabel({ value: level, label: level }, say, 'effort')
      })
    )
  )
  const setOpenState = (next: boolean): void => {
    setOpen(next)
    onOpenChange(next)
  }
  const choose = async (
    model: string,
    source?: CcSwitchProvider,
    sourceOnly?: boolean
  ): Promise<void> => {
    await onChange({
      ...value,
      launch: {
        model,
        ...(source ? { ccSwitch: { app, providerId: source.id, model } } : {})
      }
    })
    setError(null)
    if (!sourceOnly) {
      setOpenState(false)
    }
  }
  const sourceName = route
    ? (provider?.name ?? t('bots.modelSource.unavailable', 'Saved API provider unavailable'))
    : t('modelRoute.nativeSource', 'Client configuration')
  return (
    <div className="space-y-2">
      <Popover open={open} onOpenChange={setOpenState}>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            className="h-auto min-h-9 w-full justify-between text-left"
            disabled={disabled}
          >
            <span className="min-w-0">
              <span className="block text-xs text-muted-foreground">
                {t('bots.modelSource.title', 'API provider and model')}
              </span>
              <span className="block wrap-anywhere whitespace-normal">
                {sourceName}
                {value.launch?.model ? ` · ${value.launch.model}` : ''}
              </span>
            </span>
            <ChevronDown className="size-4 shrink-0" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-[min(34rem,calc(100vw-2rem))]">
          <NativeChatModelRoutePicker
            app={app}
            choices={nativeChatRouteModelChoices(choices)}
            currentValue={route?.model ?? value.launch?.model}
            currentProvider={route?.providerId}
            providers={catalog.providers}
            canUseNative={!disabled}
            canChangeRoute={!disabled}
            readOnlyReason={null}
            sourceError={catalog.error}
            onRefresh={catalog.refresh}
            busy={busy || catalog.loading}
            onSelect={choose}
          />
        </PopoverContent>
      </Popover>
      {route && levels.length ? (
        <label className="flex items-center justify-between gap-3 text-xs">
          {t('modelRoute.reasoning', 'Reasoning level')}
          <Select
            value={route.effort ?? 'default'}
            disabled={disabled || busy}
            onValueChange={(effort) => {
              setBusy(true)
              setError(null)
              void Promise.resolve()
                .then(() =>
                  onChange({
                    ...value,
                    launch: {
                      model: route.model,
                      ccSwitch: {
                        app: route.app,
                        providerId: route.providerId,
                        model: route.model,
                        ...(effort !== 'default' ? { effort } : {})
                      }
                    }
                  })
                )
                .catch((cause: unknown) => {
                  setError(cause instanceof Error ? cause.message : String(cause))
                })
                .finally(() => setBusy(false))
            }}
          >
            <SelectTrigger
              className="w-36"
              aria-label={t('modelRoute.reasoning', 'Reasoning level')}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="default">{t('modelRoute.defaultEffort', 'Default')}</SelectItem>
              {levels.map((level) => (
                <SelectItem key={level.value} value={level.value}>
                  {level.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
      ) : null}
      {route && !provider && !catalog.loading ? (
        <p role="alert" className="text-xs text-destructive">
          {t(
            'bots.modelSource.missing',
            'This API provider is unavailable. Choose a provider before starting a new conversation.'
          )}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  )
}
