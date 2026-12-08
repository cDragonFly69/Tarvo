import { useEffect, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle
} from '@/components/ui/sheet'
import { useTranslate } from '@/i18n/use-translate'
import { useMountedRef } from '@/hooks/useMountedRef'
import type {
  ImageApiProfile,
  ImageApiProviders
} from '../../../../shared/tavro-tools/image-api-contract'
import { displayToolError } from './tavro-tool-error-message'

export function ImageApiSettings(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  profile?: ImageApiProfile
  saved: (profile: ImageApiProfile) => void
  removed: () => void
}) {
  const t = useTranslate()
  const { open, onOpenChange } = props
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex w-full flex-col sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>
            {props.profile
              ? t('tavroTools.image.api.edit', 'Edit API')
              : t('tavroTools.image.api.add', 'Add API')}
          </SheetTitle>
          <SheetDescription>
            {t(
              'tavroTools.image.api.description',
              'Use your provider or Kernex pool API key and an image model.'
            )}
          </SheetDescription>
        </SheetHeader>
        {open ? <ApiForm {...props} close={() => onOpenChange(false)} /> : null}
      </SheetContent>
    </Sheet>
  )
}

function ApiForm({
  profile,
  saved,
  removed,
  close
}: {
  profile?: ImageApiProfile
  saved: (profile: ImageApiProfile) => void
  removed: () => void
  close: () => void
}) {
  const t = useTranslate()
  const mounted = useMountedRef()
  const [name, setName] = useState(profile?.name ?? '')
  const [baseUrl, setBaseUrl] = useState(profile?.baseUrl ?? 'https://api.openai.com/v1')
  const [model, setModel] = useState(profile?.model ?? '')
  const [format, setFormat] = useState<ImageApiProfile['format']>(profile?.format ?? 'gpt-image')
  const [credential, setCredential] = useState<ImageApiProfile['credential']>(
    profile?.credential ?? { kind: 'manual' }
  )
  const [key, setKey] = useState('')
  const [providers, setProviders] = useState<ImageApiProviders | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  useEffect(() => {
    void window.api.tavroTools!.imageApiProviders().then(
      (value) => {
        if (mounted.current) {
          setProviders(value)
        }
      },
      (cause) => {
        if (mounted.current) {
          setProviders({ providers: [], error: displayToolError(cause) })
        }
      }
    )
  }, [mounted])
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) {
      return
    }
    setBusy(true)
    setError(null)
    return (async () => {
      const next = await window.api.tavroTools!.imageApiSave({
        ...(profile ? { id: profile.id, revision: profile.revision } : {}),
        name,
        baseUrl: credential.kind === 'manual' ? baseUrl : '',
        model,
        format,
        credential,
        ...(key.trim() && credential.kind === 'manual' ? { key: key.trim() } : {})
      })
      if (mounted.current) {
        setKey('')
        saved(next)
        close()
      }
    })()
      .catch((cause: unknown) => {
        if (mounted.current) {
          setError(displayToolError(cause))
        }
      })
      .finally(() => {
        if (mounted.current) {
          setBusy(false)
        }
      })
  }
  const remove = async () => {
    if (!profile || busy) {
      return
    }
    setBusy(true)
    setError(null)
    return (async () => {
      await window.api.tavroTools!.imageApiDelete({ id: profile.id, revision: profile.revision })
      if (mounted.current) {
        removed()
        close()
      }
    })()
      .catch((cause: unknown) => {
        if (mounted.current) {
          setError(displayToolError(cause))
        }
      })
      .finally(() => {
        if (mounted.current) {
          setBusy(false)
        }
      })
  }
  const sourceValue =
    credential.kind === 'manual' ? 'manual' : `${credential.app}:${credential.providerId}`
  const sourceOptions = providers?.providers ?? []
  const missingSource =
    credential.kind === 'cc-switch' &&
    !sourceOptions.some(
      (entry) => `${entry.credential.app}:${entry.credential.providerId}` === sourceValue
    )
  return (
    <form
      onSubmit={(event) => void submit(event)}
      className="scrollbar-sleek flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pb-4"
    >
      <fieldset disabled={busy} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="image-api-name">
            {t('tavroTools.image.api.name', 'Configuration name')}
          </Label>
          <Input
            id="image-api-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
            maxLength={100}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="image-api-source">
            {t('tavroTools.image.api.credential', 'API credentials')}
          </Label>
          <Select
            value={sourceValue}
            onValueChange={(value) => {
              const next = sourceOptions.find(
                (entry) => `${entry.credential.app}:${entry.credential.providerId}` === value
              )
              if (value === 'manual') {
                setCredential({ kind: 'manual' })
              } else if (next) {
                setCredential(next.credential)
              }
              setKey('')
            }}
          >
            <SelectTrigger id="image-api-source" className="min-h-9 w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="manual">
                {t('tavroTools.image.api.manual', 'Enter an API key')}
              </SelectItem>
              {missingSource ? (
                <SelectItem value={sourceValue} disabled>
                  {t('tavroTools.image.api.missingSource', 'Saved CC Switch source is unavailable')}
                </SelectItem>
              ) : null}
              {sourceOptions.map((entry) => (
                <SelectItem
                  key={`${entry.credential.app}:${entry.credential.providerId}`}
                  value={`${entry.credential.app}:${entry.credential.providerId}`}
                >
                  CC Switch · {entry.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {providers?.error ? (
            <p role="status" className="text-xs text-muted-foreground">
              {providers.error}
            </p>
          ) : null}
        </div>
        {credential.kind === 'manual' ? (
          <>
            <div className="space-y-2">
              <Label htmlFor="image-api-url">
                {t('tavroTools.image.api.baseUrl', 'API base URL')}
              </Label>
              <Input
                id="image-api-url"
                type="url"
                aria-describedby="image-api-url-hint"
                value={baseUrl}
                onChange={(event) => setBaseUrl(event.target.value)}
                required
                maxLength={4096}
              />
              <p id="image-api-url-hint" className="text-xs text-muted-foreground">
                {t(
                  'tavroTools.image.api.baseUrlHint',
                  'Include the API prefix, such as https://your-kernex-host/v1. For Kernex, select OpenAI compatible below.'
                )}
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="image-api-key">{t('tavroTools.image.api.key', 'API key')}</Label>
              <Input
                id="image-api-key"
                type="password"
                autoComplete="new-password"
                value={key}
                onChange={(event) => setKey(event.target.value)}
                required={profile?.credential.kind !== 'manual'}
                maxLength={4096}
              />
              {profile?.credential.kind === 'manual' ? (
                <p className="text-xs text-muted-foreground">
                  {t(
                    'tavroTools.image.api.keepKey',
                    'Leave blank to keep the saved key. Re-enter it when changing the address.'
                  )}
                </p>
              ) : null}
            </div>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            {t(
              'tavroTools.image.api.ccHint',
              'The address and key come from CC Switch. Enter the image model supported by that provider.'
            )}
          </p>
        )}
        <div className="space-y-2">
          <Label htmlFor="image-api-format">
            {t('tavroTools.image.api.format', 'Image API format')}
          </Label>
          <Select
            value={format}
            onValueChange={(value) => setFormat(value as ImageApiProfile['format'])}
          >
            <SelectTrigger id="image-api-format" className="min-h-9 w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="gpt-image">
                {t(
                  'auto.components.tavro.tools.ImageApiSettings.edd30804dd',
                  'OpenAI GPT Image (/images/generations)'
                )}
              </SelectItem>
              <SelectItem value="openai-compatible">
                {t(
                  'auto.components.tavro.tools.ImageApiSettings.8b9c15efd1',
                  'OpenAI-compatible API (b64_json and URL)'
                )}
              </SelectItem>
              <SelectItem value="gemini-generate">
                {t(
                  'auto.components.tavro.tools.ImageApiSettings.a895f484ca',
                  'Gemini image generation (generateContent / Nano Banana)'
                )}
              </SelectItem>
              <SelectItem value="gemini-imagen">
                {t(
                  'auto.components.tavro.tools.ImageApiSettings.3b648ec932',
                  'Gemini Imagen (predict)'
                )}
              </SelectItem>
              <SelectItem value="openai-chat-image">
                {t(
                  'auto.components.tavro.tools.ImageApiSettings.dac8da02e4',
                  'Chat image generation (/chat/completions)'
                )}
              </SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="image-api-model">
            {t('tavroTools.image.api.model', 'Image model ID')}
          </Label>
          <Input
            id="image-api-model"
            value={model}
            onChange={(event) => setModel(event.target.value)}
            required
            maxLength={512}
          />
        </div>
      </fieldset>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {confirmDelete ? (
        <p className="text-sm">
          {t(
            'tavroTools.image.api.deleteHint',
            'Remove this API configuration? Generated images and history will be kept.'
          )}
        </p>
      ) : null}
      <div className="mt-auto flex flex-wrap gap-2 pt-2">
        {profile ? (
          <Button
            type="button"
            variant={confirmDelete ? 'destructive' : 'ghost'}
            disabled={busy}
            onClick={() => (confirmDelete ? void remove() : setConfirmDelete(true))}
          >
            {confirmDelete
              ? t('tavroTools.image.api.confirmDelete', 'Confirm removal')
              : t('tavroTools.image.api.remove', 'Remove API')}
          </Button>
        ) : null}
        <Button type="button" variant="ghost" className="ml-auto" disabled={busy} onClick={close}>
          {t('tavroTools.cancel', 'Cancel')}
        </Button>
        <Button type="submit" disabled={busy}>
          {busy
            ? t('tavroTools.image.api.saving', 'Saving…')
            : t('tavroTools.image.api.save', 'Save API')}
        </Button>
      </div>
    </form>
  )
}
