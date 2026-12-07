import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectMessage,
  SelectSeparator,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { nativeChatTranslationError } from '@/components/native-chat/translation/native-chat-translation-state'
import { useTranslate } from '@/i18n/use-translate'
import type {
  TranslationProfileInput,
  TranslationProviderOption,
  TranslationSource,
  TranslationState
} from '../../../../../shared/tavro-tools/chat-translation-contract'
import { SettingsRow } from '../form-controls/SettingsFormControls'
import { TranslationProfileForm } from './TranslationProfileForm'
import { TranslationProviderModel } from './TranslationProviderModel'

const clients = ['codex', 'claude'] as const
type Catalog = { providers: TranslationProviderOption[]; errors: string[] }
type Draft = TranslationProviderOption | 'manual' | 'edit'

export function TranslationSourcePicker({
  state,
  api,
  pending,
  onSelect,
  onSave,
  onClearError
}: {
  state: TranslationState
  api: Pick<NonNullable<Window['api']['nativeChatTranslation']>, 'providers'>
  pending: boolean
  onSelect: (source: TranslationSource) => Promise<boolean>
  onSave: (input: TranslationProfileInput) => Promise<boolean>
  onClearError: () => void
}) {
  const t = useTranslate()
  const [draft, setDraft] = useState<Draft | null>(null)
  const [readVersion, setReadVersion] = useState(0)
  const [catalog, setCatalog] = useState<Catalog | null>(null)
  const { source, profiles } = state
  const savedRoute = source?.kind === 'cc-switch' ? source : null
  const needsCatalog = readVersion > 0 || Boolean(savedRoute)
  useEffect(() => {
    if (!needsCatalog) {
      return
    }
    let current = true
    void Promise.allSettled(clients.map((app) => api.providers(app))).then((results) => {
      if (!current) {
        return
      }
      const providers: TranslationProviderOption[] = []
      const errors: string[] = []
      for (const result of results) {
        if (result.status === 'fulfilled') {
          providers.push(...result.value)
        } else {
          errors.push(nativeChatTranslationError(result.reason))
        }
      }
      setCatalog({ providers, errors: [...new Set(errors)] })
    })
    return () => {
      current = false
    }
  }, [api, needsCatalog, readVersion])

  const savedProfile = profiles.find(
    (profile) => source?.kind === 'profile' && profile.id === source.id
  )
  const savedProvider = catalog?.providers.find(
    (provider) => provider.id === savedRoute?.id && provider.app === savedRoute.app
  )
  const editing = draft === 'manual' || draft === 'edit'
  const pendingProvider = typeof draft === 'object' ? draft : null
  const provider = pendingProvider ?? savedProvider
  const value = draft === 'manual' ? 'manual' : (pendingProvider?.id ?? source?.id)
  const manual = t('chatTranslation.manualSetup', 'Configure manually…')
  const label = t('chatTranslation.translationProvider', 'Translation provider')
  const currentLabel =
    savedProvider?.name ??
    savedProfile?.name ??
    (savedRoute
      ? t('chatTranslation.ccSwitchModelLabel', 'CC Switch · {{model}}', {
          model: savedRoute.model
        })
      : undefined)
  const chooseModel = async (entry: TranslationProviderOption, model: string) => {
    const saved = await onSelect({ kind: 'cc-switch', app: entry.app, id: entry.id, model })
    if (saved) {
      setDraft(null)
    }
    return saved
  }
  const choose = async (id: string) => {
    onClearError()
    if (id === 'manual') {
      setDraft('manual')
      return
    }
    const profile = profiles.find((item) => item.id === id)
    if (profile) {
      if (await onSelect({ kind: 'profile', id })) {
        setDraft(null)
      }
      return
    }
    const entry = catalog?.providers.find((item) => item.id === id)
    if (!entry || entry.unavailableReason) {
      return
    }
    if (id === savedRoute?.id) {
      setDraft(null)
      return
    }
    setDraft(entry)
    if (entry.models.length === 1) {
      await chooseModel(entry, entry.models[0])
    }
  }

  return (
    <>
      <SettingsRow
        label={t('chatTranslation.currentSource', 'Current translation source')}
        description={!draft && savedProfile ? savedProfile.model : undefined}
        control={
          <div className="flex min-w-0 max-w-full items-center gap-1.5">
            <Select
              disabled={pending}
              value={value ?? ''}
              onOpenChange={(open) => {
                if (open) {
                  setReadVersion((v) => v + 1)
                }
              }}
              onValueChange={(id) => void choose(id)}
            >
              <SelectTrigger size="sm" aria-label={label} className="max-w-full min-w-0">
                <SelectValue placeholder={t('chatTranslation.chooseProvider', 'Choose a provider')}>
                  <span className="truncate">
                    {draft === 'manual' ? manual : (pendingProvider?.name ?? currentLabel)}
                  </span>
                </SelectValue>
              </SelectTrigger>
              <SelectContent
                position="popper"
                align="end"
                className="max-h-[min(20rem,var(--radix-select-content-available-height))] max-w-(--radix-select-content-available-width)"
              >
                {clients.map((app) => {
                  const entries = catalog?.providers.filter((entry) => entry.app === app) ?? []
                  return (
                    entries.length > 0 && (
                      <SelectGroup key={app}>
                        <SelectLabel>
                          {app === 'codex'
                            ? t('chatTranslation.codex', 'Codex')
                            : t('chatTranslation.claude', 'Claude')}
                        </SelectLabel>
                        {entries.map((entry) => (
                          <SelectItem
                            key={entry.id}
                            value={entry.id}
                            disabled={Boolean(entry.unavailableReason)}
                            description={entry.unavailableReason}
                          >
                            {entry.name}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    )
                  )
                })}
                {!catalog && (
                  <SelectMessage role="status">
                    {t('chatTranslation.readingProviders', 'Loading providers…')}
                  </SelectMessage>
                )}
                {catalog?.errors.map((error) => (
                  <SelectMessage role="alert" key={error}>
                    {error}
                  </SelectMessage>
                ))}
                {catalog && !catalog.providers.length && !catalog.errors.length && (
                  <SelectMessage role="status">
                    {t('chatTranslation.noApiProviders', 'No API providers are configured.')}
                  </SelectMessage>
                )}
                {profiles.length > 0 && (
                  <SelectGroup>
                    <SelectLabel>{t('chatTranslation.savedApis', 'Saved APIs')}</SelectLabel>
                    {profiles.map((profile) => (
                      <SelectItem key={profile.id} value={profile.id} description={profile.model}>
                        {profile.name}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                )}
                <SelectSeparator />
                <SelectItem value="manual">{manual}</SelectItem>
              </SelectContent>
            </Select>
            {!draft && savedProfile && (
              <Button
                variant="ghost"
                size="sm"
                disabled={pending}
                onClick={() => {
                  onClearError()
                  setDraft('edit')
                }}
              >
                {t('chatTranslation.edit', 'Edit')}
              </Button>
            )}
            {pendingProvider && (
              <Button
                variant="ghost"
                size="sm"
                disabled={pending}
                onClick={() => {
                  onClearError()
                  setDraft(null)
                }}
              >
                {t('chatTranslation.cancel', 'Cancel')}
              </Button>
            )}
          </div>
        }
      />
      {editing ? (
        <TranslationProfileForm
          key={draft === 'edit' ? savedProfile?.id : 'manual'}
          profile={draft === 'edit' ? savedProfile : undefined}
          pending={pending}
          onCancel={() => {
            onClearError()
            setDraft(null)
          }}
          onSave={(input) =>
            void onSave(input).then((saved) => {
              if (saved) {
                setDraft(null)
              }
            })
          }
        />
      ) : provider && !provider.unavailableReason ? (
        <TranslationProviderModel
          key={provider.id}
          provider={provider}
          pending={pending}
          current={provider.id === savedRoute?.id ? savedRoute.model : undefined}
          onChoose={(model) => chooseModel(provider, model)}
        />
      ) : (
        savedRoute &&
        catalog &&
        !catalog.errors.length && (
          <p role="status" className="py-2 text-xs text-muted-foreground">
            {savedProvider?.unavailableReason ??
              t(
                'chatTranslation.missingProvider',
                'The saved provider is unavailable. Choose another source.'
              )}
          </p>
        )
      )}
    </>
  )
}
