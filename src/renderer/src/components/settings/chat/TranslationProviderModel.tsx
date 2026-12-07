import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectMessage,
  SelectSeparator,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useCcSwitchModelCatalog } from '@/hooks/use-cc-switch-model-catalog'
import { useTranslate } from '@/i18n/use-translate'
import {
  translationModel,
  type TranslationProviderOption
} from '../../../../../shared/tavro-tools/chat-translation-contract'
import { SettingsRow } from '../form-controls/SettingsFormControls'

export function TranslationProviderModel({
  provider,
  current,
  pending,
  onChoose
}: {
  provider: TranslationProviderOption
  current?: string
  pending: boolean
  onChoose: (model: string) => Promise<boolean>
}) {
  const t = useTranslate()
  const [opened, setOpened] = useState(false)
  const [input, setInput] = useState<string | null>(null)
  const remote = useCcSwitchModelCatalog(provider.app, opened ? provider.id : undefined)
  const ids = [
    ...new Set([
      ...provider.models,
      ...remote.models.map(({ id }) => id),
      ...(current ? [current] : [])
    ])
  ].filter((id) => translationModel.safeParse(id).success)
  const label = t('chatTranslation.translationModel', 'Translation model')
  const manual = t('chatTranslation.enterModelId', 'Enter a model ID…')
  return (
    <SettingsRow
      label={label}
      control={
        input === null ? (
          <Select
            value={current ? `id:${current}` : ''}
            disabled={pending}
            onOpenChange={(open) => {
              if (open && opened && remote.error) {
                remote.refresh()
              }
              if (open) {
                setOpened(true)
              }
            }}
            onValueChange={(value) => {
              if (value === 'manual') {
                setInput(current ?? '')
              } else {
                void onChoose(value.slice(3))
              }
            }}
          >
            <SelectTrigger aria-label={label} size="sm" className="max-w-full">
              <SelectValue
                placeholder={t('chatTranslation.chooseModel', 'Choose a configured model')}
              />
            </SelectTrigger>
            <SelectContent
              position="popper"
              align="end"
              className="max-h-[min(20rem,var(--radix-select-content-available-height))]"
            >
              {ids.map((id) => (
                <SelectItem key={id} value={`id:${id}`}>
                  {id}
                </SelectItem>
              ))}
              {remote.loading && (
                <SelectMessage role="status">
                  {t('modelRoute.loadingProviderModels', 'Fetching provider models…')}
                </SelectMessage>
              )}
              {remote.error && <SelectMessage role="alert">{remote.error}</SelectMessage>}
              <SelectSeparator />
              <SelectItem value="manual">{manual}</SelectItem>
            </SelectContent>
          </Select>
        ) : (
          <form
            className="flex flex-wrap items-center gap-1.5"
            onSubmit={(event) => {
              event.preventDefault()
              const result = translationModel.safeParse(input)
              if (result.success) {
                void onChoose(result.data).then((saved) => {
                  if (saved) {
                    setInput(null)
                  }
                })
              }
            }}
          >
            <Input
              aria-label={label}
              value={input}
              disabled={pending}
              maxLength={200}
              className="w-44 max-w-full"
              onChange={(event) => setInput(event.target.value)}
            />
            <Button
              size="sm"
              type="submit"
              disabled={pending || !translationModel.safeParse(input).success}
            >
              {t('chatTranslation.use', 'Use')}
            </Button>
            <Button
              size="sm"
              type="button"
              variant="ghost"
              disabled={pending}
              onClick={() => setInput(null)}
            >
              {t('chatTranslation.cancel', 'Cancel')}
            </Button>
          </form>
        )
      }
    />
  )
}
