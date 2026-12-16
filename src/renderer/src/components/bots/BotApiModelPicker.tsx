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
import { useCcSwitchModelCatalog } from '@/hooks/use-cc-switch-model-catalog'
import { useAntigravityProviderSources } from '@/components/native-chat/session/options/controls/use-antigravity-provider-sources'
import { routedReasoningChoices } from '@/components/native-chat/session/options/controls/native-chat-model-settings'
import { isProviderAccountAuth } from '@/components/native-chat/session/options/controls/provider-auth-mode'
import { botLaunchForModel } from '../../../../shared/bots/bot-launch'
import { antigravityGatewayAccountId } from '../../../../shared/cc-switch/cc-switch-subscriptions'
import type { SessionOptionSelectChoice } from '../../../../shared/native-chat/input/native-chat-session-options'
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
  choices: readonly SessionOptionSelectChoice[]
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
  const direct = app === 'antigravity'
  const gateway = route && antigravityGatewayAccountId(route.providerId)
  const accounts = useAntigravityProviderSources(direct || Boolean(gateway) || open, open)
  const providers = [...accounts.providers, ...catalog.providers]
  const providerId = route?.providerId ?? (direct ? accounts.activeProviderId : undefined)
  const provider = providers.find((entry) => entry.id === providerId)
  const modelId = route?.model ?? value.launch?.model
  const currentEffort = route?.effort ?? value.launch?.options?.effort
  const models = nativeChatRouteModelChoices(choices, app)
  const discovered = useCcSwitchModelCatalog(app, provider, true)
  const sourceModel =
    discovered.models.find((entry) => entry.id === modelId) ??
    provider?.models.find((entry) => entry.id === modelId)
  const levels = modelId
    ? orderEffortLevels(
        routedReasoningChoices(
          modelId,
          sourceModel,
          {
            transport: 'agent-session',
            kind: { type: 'select', choices: models, currentValue: modelId }
          },
          undefined,
          !route || isProviderAccountAuth(provider)
        )
      )
    : []
  const setOpenState = (next: boolean): void => {
    setOpen(next)
    onOpenChange(next)
  }
  const choose = async (
    model: string,
    source?: CcSwitchProvider,
    sourceOnly?: boolean
  ): Promise<void> => {
    if (direct && source && antigravityGatewayAccountId(source.id) && !source.current) {
      await accounts.selectAccount(source.id)
    }
    const keepEffort = model === modelId && source?.id === providerId
    await onChange({
      ...value,
      launch: botLaunchForModel(
        value.launch,
        app,
        model,
        source?.id,
        keepEffort ? currentEffort : undefined
      )
    })
    setError(null)
    if (!sourceOnly) {
      setOpenState(false)
    }
  }
  const sourceName = route
    ? (provider?.name ?? t('bots.modelSource.unavailable', 'Saved API provider unavailable'))
    : (provider?.name ?? t('modelRoute.nativeSource', 'Client configuration'))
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
        <PopoverContent
          tone="source-picker"
          align="end"
          collisionPadding={12}
          className="flex h-[min(500px,calc(100vh-96px))] max-h-(--radix-popover-content-available-height) w-[min(760px,calc(100vw-24px))] max-w-(--radix-popover-content-available-width) flex-col"
        >
          <NativeChatModelRoutePicker
            app={app}
            choices={models}
            currentValue={modelId}
            currentProvider={providerId}
            providers={providers}
            antigravityModels={accounts.modelCatalog}
            nativeAccount={direct ? accounts.nativeAccount : undefined}
            canUseNative={!disabled}
            canChangeRoute={!disabled}
            readOnlyReason={null}
            sourceError={catalog.error ?? accounts.error}
            onRefresh={() => {
              catalog.refresh()
              accounts.refresh(false)
            }}
            busy={busy || accounts.switching || Boolean(disabled)}
            onSelect={choose}
          />
        </PopoverContent>
      </Popover>
      {modelId && levels.length ? (
        <label className="flex items-center justify-between gap-3 text-xs">
          {t('modelRoute.reasoning', 'Reasoning level')}
          <Select
            value={currentEffort ?? 'default'}
            disabled={disabled || busy}
            onValueChange={(effort) => {
              setBusy(true)
              setError(null)
              void Promise.resolve()
                .then(() =>
                  onChange({
                    ...value,
                    launch: botLaunchForModel(
                      value.launch,
                      app,
                      modelId,
                      providerId,
                      effort === 'default' ? undefined : effort
                    )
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
                  {nativeChatSessionChoiceLabel(level, say, 'effort')}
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
