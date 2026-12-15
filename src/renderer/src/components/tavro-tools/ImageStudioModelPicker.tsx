import { useState } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import { useCcSwitchProviders } from '@/hooks/use-cc-switch-providers'
import { NativeChatModelCombobox } from '@/components/native-chat/session/options/controls/NativeChatModelCombobox'
import { NativeChatModelIcon } from '@/components/native-chat/session/options/controls/NativeChatModelIcon'
import { nativeChatRouteModelChoices } from '@/components/native-chat/session/options/controls/native-chat-route-model-choices'
import type { ImageApiProfile } from '../../../../shared/tavro-tools/image-api-contract'
import { useImageStudioDraft } from './image-studio-draft'

export function ImageStudioModelPicker({
  profiles,
  defaultModel
}: {
  profiles: ImageApiProfile[]
  defaultModel?: string
}) {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const model = useImageStudioDraft((draft) => draft.model)
  const codex = useCcSwitchProviders('codex')
  const claude = useCcSwitchProviders('claude')
  const candidates = [
    ...profiles.map((profile) => ({ value: profile.model, label: profile.model })),
    ...[...codex.providers, ...claude.providers].flatMap((provider) =>
      provider.models.map((entry) => ({ value: entry.id, label: entry.label }))
    ),
    ...(model ? [{ value: model, label: model }] : [])
  ]
  const defaultLabel = defaultModel ?? t('tavroTools.image.defaultModel', 'Source default model')
  const error = [codex.error, claude.error].filter(Boolean).join('\n')
  const choose = (value: string | null) => {
    useImageStudioDraft.setState({ model: value })
    setOpen(false)
  }
  return (
    <Popover
      open={open}
      onOpenChange={(value) => {
        setOpen(value)
        if (value) {
          codex.refresh()
          claude.refresh()
        }
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          className="h-auto min-h-10 max-w-full"
          aria-label={t('tavroTools.image.chooseModel', 'Choose model')}
        >
          <NativeChatModelIcon model={model ?? defaultModel} />
          <span className="min-w-0 max-w-64 wrap-anywhere whitespace-normal">
            {model ?? defaultLabel}
          </span>
          <ChevronDown className="size-4 shrink-0" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(25rem,calc(100vw-2rem))]">
        <div className="border-b border-border p-1">
          <Button
            variant="ghost-inset"
            className="h-auto min-h-10 w-full justify-start"
            aria-pressed={model === null}
            onClick={() => choose(null)}
          >
            <span className="min-w-0 flex-1 wrap-anywhere whitespace-normal text-left">
              {defaultLabel}
            </span>
            {model === null ? <Check className="size-4" /> : null}
          </Button>
        </div>
        <NativeChatModelCombobox
          density="default"
          choices={nativeChatRouteModelChoices(candidates)}
          currentValue={model ?? defaultModel}
          readOnly={false}
          readOnlyReason={null}
          busy={false}
          allowCustomModel
          onSelect={choose}
        />
        {error ? (
          <p role="status" className="whitespace-pre-wrap px-3 py-2 text-xs text-destructive">
            {error}
          </p>
        ) : null}
        <p className="border-t border-border px-3 py-2 text-xs text-muted-foreground">
          {t(
            'tavroTools.image.modelHint',
            'Select any model or enter its ID. Image support depends on the selected source.'
          )}
        </p>
      </PopoverContent>
    </Popover>
  )
}
