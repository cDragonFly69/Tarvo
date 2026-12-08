import { encodeBase64Bytes } from '@/lib/base64-bytes'
import { useState } from 'react'
import { useStudioImageUrl } from './use-studio-image-url'
import {
  Check,
  Copy,
  Download,
  FolderOpen,
  ImagePlus,
  Maximize2,
  RotateCcw,
  Square,
  Trash2
} from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import type {
  ImageStudioJob,
  StudioImageSummary,
  StudioReferenceImageInput
} from '../../../../shared/tavro-tools/image-studio-contract'
import { ImageStudioLightbox } from './ImageStudioLightbox'
import { displayToolError } from './tavro-tool-error-message'
import { imageAttemptLabel, imageJobLabel } from './tavro-tool-labels'

export const isImageJobActive = (job: ImageStudioJob): boolean =>
  job.state === 'queued' || job.state === 'running'

function ImageTile({
  jobId,
  image,
  single,
  onOpenLightbox,
  onUseAsReference
}: {
  jobId: string
  image: StudioImageSummary
  single: boolean
  onOpenLightbox: () => void
  onUseAsReference: (ref: StudioReferenceImageInput) => void
}) {
  const t = useTranslate()
  const { url, error } = useStudioImageUrl(jobId, image)
  const [copied, setCopied] = useState(false)

  const handleCopy = async () => {
    try {
      await window.api?.tavroTools?.imageCopyToClipboard(jobId, image.id, image.sha256)
      setCopied(true)
      toast.success(
        t('auto.components.tavro.tools.ImageStudioResults.74fc009369', 'Image copied to clipboard')
      )
      window.setTimeout(() => setCopied(false), 1500)
    } catch (cause) {
      toast.error(displayToolError(cause))
    }
  }

  const handleReveal = async () => {
    try {
      await window.api?.tavroTools?.imageRevealInFinder(jobId, image.id, image.sha256)
    } catch (cause) {
      toast.error(displayToolError(cause))
    }
  }

  const handleReference = async () => {
    try {
      const data = await window.api?.tavroTools?.imageFile(jobId, image.id, image.sha256)
      if (!data) {
        return
      }
      onUseAsReference({
        name: image.name,
        mime: data.mime,
        dataBase64: encodeBase64Bytes(new Uint8Array(data.bytes))
      })
      toast.success(
        t('auto.components.tavro.tools.ImageStudioResults.8d7d0e2ac8', 'Added to reference images')
      )
    } catch (cause) {
      toast.error(displayToolError(cause))
    }
  }

  if (error) {
    return (
      <div className="flex aspect-square items-center justify-center rounded-xl border border-destructive/40 bg-destructive/5 p-3 text-center text-xs text-destructive">
        {error}
      </div>
    )
  }

  return (
    <figure
      className={cn(
        'group relative overflow-hidden rounded-xl border border-border/70 bg-muted/25 transition-colors hover:border-border',
        single && 'mx-auto max-w-2xl'
      )}
    >
      <button
        type="button"
        onClick={onOpenLightbox}
        className="block w-full cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {url ? (
          <img
            src={url}
            alt={image.name}
            className={cn(
              'w-full object-contain',
              single ? 'max-h-[56vh] bg-black/5 dark:bg-black/30' : 'aspect-square object-cover'
            )}
          />
        ) : (
          <div className="flex aspect-square items-center justify-center text-xs text-muted-foreground">
            {t('auto.components.tavro.tools.ImageStudioResults.5d082728d6', 'Loading image…')}
          </div>
        )}
      </button>

      {url ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between gap-1 bg-gradient-to-t from-black/75 via-black/40 to-transparent px-2.5 pb-2 pt-6 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
          <span className="truncate text-[11px] text-white/85">{image.accountName}</span>
          <div className="pointer-events-auto flex items-center gap-1">
            <button
              type="button"
              title={t(
                'auto.components.tavro.tools.ImageStudioResults.5049a70b56',
                'Enlarge image'
              )}
              onClick={onOpenLightbox}
              className="rounded-md bg-black/50 p-1.5 text-white/90 hover:bg-black/75"
            >
              <Maximize2 className="size-3.5" />
            </button>
            <button
              type="button"
              title={t('auto.components.tavro.tools.ImageStudioResults.50896be291', 'Copy image')}
              onClick={() => void handleCopy()}
              className="rounded-md bg-black/50 p-1.5 text-white/90 hover:bg-black/75"
            >
              {copied ? (
                <Check className="size-3.5 text-emerald-400" />
              ) : (
                <Copy className="size-3.5" />
              )}
            </button>
            <button
              type="button"
              title={t(
                'auto.components.tavro.tools.ImageStudioResults.865c1b8adc',
                'Refine using this reference image'
              )}
              onClick={() => void handleReference()}
              className="rounded-md bg-black/50 p-1.5 text-white/90 hover:bg-black/75"
            >
              <ImagePlus className="size-3.5" />
            </button>
            <button
              type="button"
              title={t(
                'auto.components.tavro.tools.ImageStudioResults.0c2b60a798',
                'Show in file manager'
              )}
              onClick={() => void handleReveal()}
              className="rounded-md bg-black/50 p-1.5 text-white/90 hover:bg-black/75"
            >
              <FolderOpen className="size-3.5" />
            </button>
            <a
              href={url}
              download={image.name}
              title={t(
                'auto.components.tavro.tools.ImageStudioResults.7a83e8158a',
                'Download image'
              )}
              className="rounded-md bg-black/50 p-1.5 text-white/90 hover:bg-black/75"
            >
              <Download className="size-3.5" />
            </a>
          </div>
        </div>
      ) : null}
    </figure>
  )
}

export function StudioJob({
  job,
  stopping,
  onStop,
  onDelete,
  onReusePrompt,
  onUseAsReference
}: {
  job: ImageStudioJob
  stopping: boolean
  onStop: () => void
  onDelete: () => void
  onReusePrompt: (job: ImageStudioJob) => void
  onUseAsReference: (ref: StudioReferenceImageInput) => void
}) {
  const t = useTranslate()
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null)
  const active = isImageJobActive(job)
  const lightboxImage = lightboxIndex !== null ? job.images[lightboxIndex] : undefined
  const { url: lightboxUrl } = useStudioImageUrl(
    lightboxIndex !== null ? job.id : undefined,
    lightboxImage
  )

  return (
    <article className="mx-auto w-full max-w-4xl space-y-4 px-5 py-5">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={job.state === 'failed' ? 'destructive' : 'secondary'}>
          {stopping && active
            ? t('auto.components.tavro.tools.ImageStudioResults.51459413b8', 'Stopping…')
            : imageJobLabel(t, job.state)}
        </Badge>
        <span className="text-xs tabular-nums text-muted-foreground">
          {job.images.length} / {job.count} 张
        </span>
        {job.model ? (
          <span className="rounded bg-secondary/70 px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
            {job.model}
          </span>
        ) : null}
        {job.aspectRatio ? (
          <span className="rounded bg-secondary/70 px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
            {job.aspectRatio}
          </span>
        ) : null}
        {job.quality === 'hd' ? (
          <span className="rounded bg-primary/15 px-1.5 py-0.5 text-[11px] font-medium text-primary">
            {t('auto.components.tavro.tools.ImageStudioResults.0501b9d24a', 'HD')}
          </span>
        ) : null}
        {job.referenceImageCount ? (
          <span className="rounded bg-secondary/70 px-1.5 py-0.5 text-[11px] text-muted-foreground">
            {t(
              'auto.components.tavro.tools.ImageStudioResults.1b0ff88e04',
              'Reference images: {{value0}}',
              { value0: job.referenceImageCount }
            )}
          </span>
        ) : null}

        <div className="ml-auto flex items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 text-xs"
            onClick={() => onReusePrompt(job)}
          >
            <RotateCcw className="size-3.5" />
            {t('auto.components.tavro.tools.ImageStudioResults.79f3d588db', 'Reuse prompt')}
          </Button>
          {active ? (
            <Button
              type="button"
              variant="destructive"
              size="sm"
              className="h-8 text-xs"
              disabled={stopping}
              onClick={onStop}
            >
              <Square className="size-3.5" />
              {t('auto.components.tavro.tools.ImageStudioResults.5d95a75032', 'Stop')}
            </Button>
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              title={t(
                'auto.components.tavro.tools.ImageStudioResults.57d6e4e522',
                'Delete this batch'
              )}
              onClick={onDelete}
            >
              <Trash2 className="size-4 text-muted-foreground hover:text-destructive" />
            </Button>
          )}
        </div>
      </div>

      <p className="scrollbar-sleek max-h-28 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-border/60 bg-muted/20 px-3 py-2 text-sm leading-relaxed text-foreground">
        {job.prompt}
      </p>

      {job.error ? (
        <p
          role="status"
          className={cn(
            'rounded-lg border px-3 py-2 text-xs',
            job.state === 'failed'
              ? 'border-destructive/40 bg-destructive/10 text-destructive'
              : 'border-border bg-muted/30 text-muted-foreground'
          )}
        >
          {job.error}
        </p>
      ) : null}

      {job.images.length > 0 ? (
        <div
          className={cn(
            'grid gap-3',
            job.images.length === 1
              ? 'grid-cols-1'
              : job.images.length === 2
                ? 'grid-cols-1 sm:grid-cols-2'
                : 'grid-cols-2 lg:grid-cols-3'
          )}
        >
          {job.images.map((image, idx) => (
            <ImageTile
              key={image.id}
              jobId={job.id}
              image={image}
              single={job.images.length === 1}
              onOpenLightbox={() => setLightboxIndex(idx)}
              onUseAsReference={onUseAsReference}
            />
          ))}
        </div>
      ) : active ? (
        <div className="flex h-56 items-center justify-center rounded-xl border border-dashed border-border/70 bg-muted/15 text-sm text-muted-foreground">
          {job.state === 'queued'
            ? t(
                'auto.components.tavro.tools.ImageStudioResults.2748e26ad9',
                'Queued, waiting for the previous batch…'
              )
            : t('auto.components.tavro.tools.ImageStudioResults.224e0488a8', 'Generating images…')}
        </div>
      ) : null}

      {job.attempts.length > 0 ? (
        <details className="rounded-lg border border-border/50 bg-muted/15 px-3 py-2">
          <summary className="cursor-pointer text-xs text-muted-foreground">
            {t(
              'auto.components.tavro.tools.ImageStudioResults.c2ecc6dd02',
              'Execution history ({{value0}} calls)',
              { value0: job.attempts.length }
            )}
          </summary>
          <ol className="mt-2 space-y-1 text-xs text-muted-foreground">
            {job.attempts.map((attempt) => (
              <li key={attempt.id} className="break-words">
                <span className="font-medium text-foreground">{attempt.accountName}</span>
                {' · '}
                <span>{imageAttemptLabel(t, attempt.state)}</span>
                {attempt.detail ? ` — ${attempt.detail}` : ''}
              </li>
            ))}
          </ol>
        </details>
      ) : null}

      {lightboxIndex !== null ? (
        <ImageStudioLightbox
          job={job}
          index={lightboxIndex}
          imageUrl={lightboxUrl}
          onChangeIndex={setLightboxIndex}
          onClose={() => setLightboxIndex(null)}
          onUseAsReference={onUseAsReference}
        />
      ) : null}
    </article>
  )
}
