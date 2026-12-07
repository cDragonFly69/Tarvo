import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import {
  translationProtocol,
  type TranslationProfile,
  type TranslationProfileInput,
  type TranslationProtocol
} from '../../../../../shared/tavro-tools/chat-translation-contract'

const protocolLabels: Record<TranslationProtocol, string> = {
  'openai-compatible': 'Chat Completions',
  responses: 'Responses',
  anthropic: 'Anthropic Messages',
  deepseek: 'DeepSeek'
}
const blankProfile: TranslationProfileInput = {
  name: '',
  baseUrl: '',
  model: '',
  protocol: 'openai-compatible'
}

export function TranslationProfileForm({
  profile,
  pending,
  onSave,
  onCancel
}: {
  profile?: TranslationProfile
  pending: boolean
  onSave: (value: TranslationProfileInput) => void
  onCancel: () => void
}) {
  const t = useTranslate()
  const [input, setInput] = useState<TranslationProfileInput>(() => ({
    ...(profile ?? blankProfile)
  }))
  const save = (event: FormEvent): void => {
    event.preventDefault()
    onSave(input.key?.trim() ? input : { ...input, key: undefined })
  }
  return (
    <form onSubmit={save} className="@container border-t border-border py-3">
      <fieldset disabled={pending} className="grid min-w-0 gap-3 @md:grid-cols-2">
        <label className="min-w-0 space-y-1 text-sm">
          {t('chatTranslation.profileName', 'Configuration name')}
          <Input
            required
            value={input.name}
            onChange={(event) => setInput({ ...input, name: event.target.value })}
          />
        </label>
        <label className="min-w-0 space-y-1 text-sm">
          {t('chatTranslation.protocol', 'API protocol')}
          <Select
            value={input.protocol}
            onValueChange={(protocol) =>
              setInput({ ...input, protocol: translationProtocol.parse(protocol) })
            }
          >
            <SelectTrigger aria-label={t('chatTranslation.protocol', 'API protocol')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(protocolLabels).map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
        <label className="min-w-0 space-y-1 text-sm @md:col-span-2">
          {t('chatTranslation.baseUrl', 'API base URL')}
          <Input
            required
            type="url"
            value={input.baseUrl}
            onChange={(event) => setInput({ ...input, baseUrl: event.target.value })}
          />
        </label>
        <label className="min-w-0 space-y-1 text-sm">
          {t('chatTranslation.modelId', 'Model ID')}
          <Input
            required
            value={input.model}
            onChange={(event) => setInput({ ...input, model: event.target.value })}
          />
        </label>
        <label className="min-w-0 space-y-1 text-sm">
          {t('chatTranslation.apiKey', 'API key')}
          <Input
            required={!profile}
            type="password"
            autoComplete="new-password"
            placeholder={
              profile
                ? t('chatTranslation.keepKey', 'Leave blank to keep the saved key')
                : undefined
            }
            value={input.key ?? ''}
            onChange={(event) => setInput({ ...input, key: event.target.value })}
          />
        </label>
      </fieldset>
      <div className="mt-3 flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={onCancel}>
          {t('chatTranslation.cancel', 'Cancel')}
        </Button>
        <Button type="submit" size="sm" disabled={pending}>
          {t('chatTranslation.saveAndUse', 'Save and use')}
        </Button>
      </div>
    </form>
  )
}
