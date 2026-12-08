import { useEffect, useState } from 'react'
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

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

export function useStudioImageUrl(
  jobId: string | undefined,
  image: StudioImageSummary | undefined
): { url: string | null; error: string | null } {
  const [url, setUrl] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!jobId || !image) {
      setUrl(null)
      setError(null)
      return
    }
    let alive = true
    let objectUrl: string | undefined
    const api = window.api?.tavroTools
    if (!api) {
      setError('生图预览需要在 Tavro 桌面端使用。')
      return
    }
    void api.imageFile(jobId, image.id, image.sha256).then(
      ({ bytes, mime }) => {
        if (alive) {
          objectUrl = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: mime }))
          setUrl(objectUrl)
          setError(null)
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
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl)
      }
    }
  }, [image, jobId])

  return { url, error }
}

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
  const { url, error } = useStudioImageUrl(jobId, image)
  const [copied, setCopied] = useState(false)

  const handleCopy = async () => {
    try {
      await window.api?.tavroTools?.imageCopyToClipboard(jobId, image.id, image.sha256)
      setCopied(true)
      toast.success('已复制图片到剪贴板')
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
        dataBase64: bytesToBase64(new Uint8Array(data.bytes))
      })
      toast.success('已添加到参考图')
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
            正在加载图片…
          </div>
        )}
      </button>

      {url ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between gap-1 bg-gradient-to-t from-black/75 via-black/40 to-transparent px-2.5 pb-2 pt-6 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
          <span className="truncate text-[11px] text-white/85">{image.accountName}</span>
          <div className="pointer-events-auto flex items-center gap-1">
            <button
              type="button"
              title="放大查看"
              onClick={onOpenLightbox}
              className="rounded-md bg-black/50 p-1.5 text-white/90 hover:bg-black/75"
            >
              <Maximize2 className="size-3.5" />
            </button>
            <button
              type="button"
              title="复制图片"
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
              title="作为参考图继续微调"
              onClick={() => void handleReference()}
              className="rounded-md bg-black/50 p-1.5 text-white/90 hover:bg-black/75"
            >
              <ImagePlus className="size-3.5" />
            </button>
            <button
              type="button"
              title="在访达中显示"
              onClick={() => void handleReveal()}
              className="rounded-md bg-black/50 p-1.5 text-white/90 hover:bg-black/75"
            >
              <FolderOpen className="size-3.5" />
            </button>
            <a
              href={url}
              download={image.name}
              title="下载图片"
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
          {stopping && active ? '正在停止…' : imageJobLabel(t, job.state)}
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
            高清
          </span>
        ) : null}
        {job.referenceImageCount ? (
          <span className="rounded bg-secondary/70 px-1.5 py-0.5 text-[11px] text-muted-foreground">
            参考图 ×{job.referenceImageCount}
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
            复用提示词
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
              停止
            </Button>
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              title="删除此批次"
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
          {job.state === 'queued' ? '已进入队列，等待前一批次完成…' : '正在生成图片，请稍候…'}
        </div>
      ) : null}

      {job.attempts.length > 0 ? (
        <details className="rounded-lg border border-border/50 bg-muted/15 px-3 py-2">
          <summary className="cursor-pointer text-xs text-muted-foreground">
            执行记录（{job.attempts.length} 次调用）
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
