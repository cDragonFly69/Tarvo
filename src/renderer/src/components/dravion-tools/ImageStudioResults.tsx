import { useEffect, useState } from 'react'
import { Download, Square } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { translate } from '@/i18n/i18n'
import { useTranslate } from '@/i18n/use-translate'
import type {
  ImageStudioJob,
  StudioImageSummary
} from '../../../../shared/dravion-tools/image-studio-contract'
import { displayToolError } from './dravion-tool-error-message'
import { imageAttemptLabel, imageJobLabel } from './dravion-tool-labels'

export const isImageJobActive = (job: ImageStudioJob): boolean =>
  job.state === 'queued' || job.state === 'running'

function StudioPreview({ jobId, image }: { jobId: string; image: StudioImageSummary }) {
  const t = useTranslate()
  const [preview, setPreview] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    let url: string | undefined
    const read = async () => {
      const api = window.api.dravionTools
      if (!api) {
        throw new Error(
          translate(
            'dravionTools.image.desktopOnly',
            'Image studio requires the Tavro desktop app and local Codex.'
          )
        )
      }
      return api.imageFile(jobId, image.id, image.sha256)
    }
    void read().then(
      ({ bytes, mime }) => {
        if (alive) {
          url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: mime }))
          setPreview(url)
        }
      },
      (cause: unknown) => {
        if (alive) {
          setError(displayToolError(cause))
        }
      }
    )
    return () => {
      alive = false
      if (url) {
        URL.revokeObjectURL(url)
      }
    }
  }, [image.id, image.sha256, jobId])

  if (!preview || error) {
    return (
      <p
        role={error ? 'alert' : 'status'}
        className={error ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}
      >
        {error ?? t('dravionTools.image.loadingPreview', 'Loading image…')}
      </p>
    )
  }
  return (
    <figure className="min-w-0 space-y-2">
      <div className="rounded-md border border-border bg-muted/30 p-2">
        <img
          src={preview}
          alt={image.name}
          className="mx-auto max-h-[58vh] max-w-full object-contain"
          onError={() =>
            setError(t('dravionTools.image.decodeError', 'The image could not be decoded.'))
          }
        />
      </div>
      <figcaption className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>
          {image.name} · {image.accountName}
        </span>
        <Button asChild variant="outline" className="min-h-9 text-sm [&_svg]:size-5">
          <a href={preview} download={image.name}>
            <Download />
            {t('dravionTools.image.download', 'Download')}
          </a>
        </Button>
      </figcaption>
    </figure>
  )
}

export function StudioJob({
  job,
  stopping,
  onStop
}: {
  job: ImageStudioJob
  stopping: boolean
  onStop: () => void
}) {
  const t = useTranslate()
  const [chosen, setChosen] = useState<string>()
  const selected = job.images.find((image) => image.id === chosen) ?? job.images.at(-1)
  return (
    <article className="mx-auto w-full max-w-3xl space-y-4 px-5 py-5">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={job.state === 'failed' ? 'destructive' : 'secondary'}>
          {stopping && isImageJobActive(job)
            ? t('dravionTools.image.stopping', 'Waiting for stop confirmation')
            : imageJobLabel(t, job.state)}
        </Badge>
        <span className="text-xs text-muted-foreground">
          {t('dravionTools.image.progress', '{{completed}} / {{total}} images', {
            completed: job.images.length,
            total: job.count
          })}
        </span>
        {isImageJobActive(job) ? (
          <Button
            variant="ghost"
            className="ml-auto min-h-9 text-sm [&_svg]:size-5"
            disabled={stopping}
            onClick={onStop}
          >
            <Square />
            {t('dravionTools.image.stop', 'Stop')}
          </Button>
        ) : null}
      </div>
      <h2 className="scrollbar-sleek max-h-32 overflow-auto whitespace-pre-wrap break-words text-sm leading-relaxed">
        {job.prompt}
      </h2>
      {job.model ? (
        <p className="break-words text-sm text-muted-foreground">
          {t('dravionTools.image.batchModel', 'Model: {{model}}', { model: job.model })}
        </p>
      ) : null}
      {job.error ? (
        <p
          role="status"
          className={
            job.state === 'failed' ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'
          }
        >
          {job.error}
        </p>
      ) : null}
      {selected ? (
        <>
          {job.images.length > 1 ? (
            <div
              className="flex flex-wrap gap-1.5"
              aria-label={t('dravionTools.image.batchImages', 'Images in this batch')}
            >
              {job.images.map((image) => (
                <Button
                  key={image.id}
                  className="min-h-9 text-sm"
                  variant={selected.id === image.id ? 'secondary' : 'outline'}
                  aria-pressed={selected.id === image.id}
                  onClick={() => setChosen(image.id)}
                >
                  {image.name}
                </Button>
              ))}
            </div>
          ) : null}
          <StudioPreview key={selected.id} jobId={job.id} image={selected} />
        </>
      ) : null}
      {job.attempts.length ? (
        <details className="border-t border-border pt-3 text-sm">
          <summary className="cursor-pointer text-muted-foreground">
            {t('dravionTools.image.attempts', 'Generation attempts')}
          </summary>
          <ol className="mt-2 space-y-1 text-xs">
            {job.attempts.map((attempt) => (
              <li key={attempt.id} className="break-words">
                {attempt.accountName} · {imageAttemptLabel(t, attempt.state)}
                {attempt.detail ? (
                  <span className="ml-2 text-muted-foreground">{attempt.detail}</span>
                ) : null}
              </li>
            ))}
          </ol>
        </details>
      ) : null}
    </article>
  )
}
