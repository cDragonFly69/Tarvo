import { useRef, type FormEvent } from 'react'
import { ImagePlus, Send, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/class-names'
import {
  MAX_STUDIO_IMAGES,
  MAX_STUDIO_PROMPT_LENGTH,
  type ImageStudioAccount,
  type StudioAspectRatio
} from '../../../../shared/tavro-tools/image-studio-contract'
import type {
  ImageApiProfile,
  ImageApiProviderOption
} from '../../../../shared/tavro-tools/image-api-contract'
import { ImageStudioSourcePicker } from './ImageStudioSourcePicker'
import { useImageStudioDraft } from './image-studio-draft'
import { useTranslate } from '@/i18n/use-translate'

const COUNTS = Array.from({ length: MAX_STUDIO_IMAGES }, (_, index) => index + 1)
const ASPECT_RATIOS: readonly StudioAspectRatio[] = ['1:1', '16:9', '9:16', '4:3', '3:2']

export function ImageStudioComposer({
  accounts,
  accountsLoading,
  accountsError,
  refreshAccounts,
  profiles,
  profilesLoading,
  profilesError,
  refreshProfiles,
  ccProviders,
  refreshCcProviders,
  modelChoices,
  sourceReady,
  working,
  submitting,
  error,
  onAddReferenceFiles,
  onSubmit
}: {
  accounts: ImageStudioAccount[] | null
  accountsLoading: boolean
  accountsError: string | null
  refreshAccounts: () => Promise<void>
  profiles: ImageApiProfile[]
  profilesLoading: boolean
  profilesError: string | null
  refreshProfiles: () => Promise<void>
  ccProviders: ImageApiProviderOption[]
  refreshCcProviders: () => Promise<void>
  modelChoices: readonly string[]
  sourceReady: boolean
  working: boolean
  submitting: boolean
  error: string | null
  onAddReferenceFiles: (files: FileList | File[]) => Promise<void>
  onSubmit: (event?: FormEvent) => Promise<void>
}) {
  const t = useTranslate()
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const { source, model, prompt, count, rotation, aspectRatio, quality, referenceImages } =
    useImageStudioDraft()
  const selectedAccounts = source?.kind === 'accounts' ? source.accountIds : []

  return (
    <form
      onSubmit={(e) => void onSubmit(e)}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        if (e.dataTransfer.files?.length) {
          void onAddReferenceFiles(e.dataTransfer.files)
        }
      }}
      className="shrink-0 px-4 pb-4 pt-2"
    >
      <div className="mx-auto max-w-4xl rounded-2xl border border-border/80 bg-card/80 p-3 shadow-sm">
        {error ? (
          <p role="alert" className="mb-2 text-xs text-destructive">
            {error}
          </p>
        ) : null}

        {referenceImages.length > 0 ? (
          <div className="mb-2 flex flex-wrap items-center gap-2">
            {referenceImages.map((ref, idx) => (
              <div
                key={`${ref.name}-${idx}`}
                className="group relative size-12 overflow-hidden rounded-lg border border-border"
              >
                <img
                  src={`data:${ref.mime};base64,${ref.dataBase64}`}
                  alt={ref.name}
                  className="size-full object-cover"
                />
                <button
                  type="button"
                  onClick={() =>
                    useImageStudioDraft.setState({
                      referenceImages: referenceImages.filter((_, i) => i !== idx)
                    })
                  }
                  className="absolute top-0.5 right-0.5 rounded-full bg-black/70 p-0.5 text-white opacity-0 transition-opacity group-hover:opacity-100"
                >
                  <X className="size-3" />
                </button>
              </div>
            ))}
          </div>
        ) : null}

        <Textarea
          value={prompt}
          onChange={(e) => useImageStudioDraft.setState({ prompt: e.target.value })}
          onPaste={(e) => {
            const files = Array.from(e.clipboardData.files).filter((f) =>
              f.type.startsWith('image/')
            )
            if (files.length > 0) {
              e.preventDefault()
              void onAddReferenceFiles(files)
            }
          }}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
              e.preventDefault()
              void onSubmit()
            }
          }}
          maxLength={MAX_STUDIO_PROMPT_LENGTH}
          placeholder={t(
            'auto.components.tavro.tools.ImageStudioComposer.58e65ba7f1',
            'Describe your image; drop or paste reference images…'
          )}
          className="min-h-[64px] max-h-40 resize-none border-0 bg-transparent p-0 text-sm shadow-none focus-visible:ring-0"
        />

        <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-border/50 pt-2.5">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files) {
                void onAddReferenceFiles(e.target.files)
                e.target.value = ''
              }
            }}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            title={t(
              'auto.components.tavro.tools.ImageStudioComposer.e9db15bb9c',
              'Upload reference images (up to 4)'
            )}
            onClick={() => fileInputRef.current?.click()}
            className="h-8 w-8 rounded-lg border border-border/70 bg-secondary/40"
          >
            <ImagePlus className="size-4" />
          </Button>

          <ImageStudioSourcePicker
            accounts={accounts}
            accountsLoading={accountsLoading}
            accountsError={accountsError}
            refreshAccounts={refreshAccounts}
            profiles={profiles}
            profilesLoading={profilesLoading}
            profilesError={profilesError}
            refreshProfiles={refreshProfiles}
            ccProviders={ccProviders}
            refreshCcProviders={refreshCcProviders}
          />

          <Select
            value={model ?? '__default__'}
            onValueChange={(value) =>
              useImageStudioDraft.setState({ model: value === '__default__' ? null : value })
            }
          >
            <SelectTrigger className="h-8 w-40 rounded-lg border-border/70 bg-secondary/40 text-xs">
              <SelectValue
                placeholder={t(
                  'auto.components.tavro.tools.ImageStudioComposer.bb9c8a2706',
                  'Default model'
                )}
              />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__default__">
                {t('auto.components.tavro.tools.ImageStudioComposer.bb9c8a2706', 'Default model')}
              </SelectItem>
              {modelChoices.map((id) => (
                <SelectItem key={id} value={id}>
                  {id}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <div className="flex items-center rounded-lg border border-border/70 bg-secondary/30 p-0.5">
            {ASPECT_RATIOS.map((ratio) => (
              <button
                key={ratio}
                type="button"
                onClick={() => useImageStudioDraft.setState({ aspectRatio: ratio })}
                className={cn(
                  'rounded-md px-2 py-1 font-mono text-[11px] transition-colors',
                  aspectRatio === ratio
                    ? 'bg-background font-medium text-foreground shadow-2xs'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {ratio}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() =>
              useImageStudioDraft.setState({
                quality: quality === 'hd' ? 'standard' : 'hd'
              })
            }
            className={cn(
              'h-8 rounded-lg border px-2.5 text-xs font-medium transition-colors',
              quality === 'hd'
                ? 'border-primary/50 bg-primary/15 text-primary'
                : 'border-border/70 bg-secondary/40 text-muted-foreground hover:text-foreground'
            )}
          >
            {quality === 'hd'
              ? t('auto.components.tavro.tools.ImageStudioComposer.15a8295ef3', 'High definition')
              : t('auto.components.tavro.tools.ImageStudioComposer.03becce29f', 'Standard quality')}
          </button>

          <Select
            value={String(count)}
            onValueChange={(v) => useImageStudioDraft.setState({ count: Number(v) })}
          >
            <SelectTrigger className="h-8 w-20 rounded-lg border-border/70 bg-secondary/40 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {COUNTS.map((n) => (
                <SelectItem key={n} value={String(n)}>
                  {n} 张
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {source?.kind === 'accounts' && selectedAccounts.length > 1 ? (
            <label className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
              <Checkbox
                checked={rotation}
                onCheckedChange={(checked) =>
                  useImageStudioDraft.setState({ rotation: checked === true })
                }
              />
              <span>
                {t(
                  'auto.components.tavro.tools.ImageStudioComposer.ed0e0f40a8',
                  'Rotate accounts at quota limit'
                )}
              </span>
            </label>
          ) : null}

          <Button
            type="submit"
            size="sm"
            disabled={!prompt.trim() || !sourceReady || submitting}
            className="ml-auto h-8 gap-1.5 rounded-lg px-3.5 text-xs"
          >
            <Send className="size-3.5" />
            {submitting
              ? t('auto.components.tavro.tools.ImageStudioComposer.b6a94357f7', 'Submitting…')
              : working
                ? t('auto.components.tavro.tools.ImageStudioComposer.2a8ba9c483', 'Add to queue')
                : t('auto.components.tavro.tools.ImageStudioComposer.f7afeae658', 'Generate')}
          </Button>
        </div>
      </div>
    </form>
  )
}
