import { useEffect } from 'react'
import { ChevronLeft, ChevronRight, Copy, Download, ImagePlus, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import type {
  ImageStudioJob,
  StudioReferenceImageInput
} from '../../../../shared/tavro-tools/image-studio-contract'
import { displayToolError } from './tavro-tool-error-message'

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

export function ImageStudioLightbox({
  job,
  index,
  imageUrl,
  onChangeIndex,
  onClose,
  onUseAsReference
}: {
  job: ImageStudioJob
  index: number
  imageUrl: string | null
  onChangeIndex: (next: number) => void
  onClose: () => void
  onUseAsReference: (ref: StudioReferenceImageInput) => void
}) {
  const image = job.images[index]

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
      } else if (event.key === 'ArrowLeft' && index > 0) {
        onChangeIndex(index - 1)
      } else if (event.key === 'ArrowRight' && index < job.images.length - 1) {
        onChangeIndex(index + 1)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [index, job.images.length, onChangeIndex, onClose])

  if (!image) {
    return null
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex flex-col bg-black/90 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex items-center justify-between gap-3 px-4 py-3 text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0">
          <div className="truncate text-sm font-medium">
            {image.name} ({index + 1} / {job.images.length})
          </div>
          <div className="truncate text-xs text-white/65">
            {image.accountName}
            {job.model ? ` · ${job.model}` : ''}
            {job.aspectRatio ? ` · ${job.aspectRatio}` : ''}
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={async () => {
              try {
                await window.api?.tavroTools?.imageCopyToClipboard(job.id, image.id, image.sha256)
                toast.success('已复制图片到剪贴板')
              } catch (cause) {
                toast.error(displayToolError(cause))
              }
            }}
          >
            <Copy className="size-3.5" />
            复制
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={async () => {
              try {
                const data = await window.api?.tavroTools?.imageFile(job.id, image.id, image.sha256)
                if (data) {
                  onUseAsReference({
                    name: image.name,
                    mime: data.mime,
                    dataBase64: bytesToBase64(new Uint8Array(data.bytes))
                  })
                  toast.success('已添加到参考图')
                  onClose()
                }
              } catch (cause) {
                toast.error(displayToolError(cause))
              }
            }}
          >
            <ImagePlus className="size-3.5" />
            作参考图
          </Button>
          {imageUrl ? (
            <Button asChild variant="secondary" size="sm">
              <a href={imageUrl} download={image.name}>
                <Download className="size-3.5" />
                下载
              </a>
            </Button>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="text-white hover:bg-white/15"
            onClick={onClose}
          >
            <X className="size-4" />
          </Button>
        </div>
      </div>

      <div className="relative flex min-h-0 flex-1 items-center justify-center px-12 pb-6">
        {index > 0 ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onChangeIndex(index - 1)
            }}
            className="absolute left-3 rounded-full bg-white/15 p-2 text-white hover:bg-white/25"
          >
            <ChevronLeft className="size-5" />
          </button>
        ) : null}
        {imageUrl ? (
          <img
            src={imageUrl}
            alt={image.name}
            onClick={(e) => e.stopPropagation()}
            className="max-h-full max-w-full rounded-lg object-contain shadow-2xl"
          />
        ) : null}
        {index < job.images.length - 1 ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onChangeIndex(index + 1)
            }}
            className="absolute right-3 rounded-full bg-white/15 p-2 text-white hover:bg-white/25"
          >
            <ChevronRight className="size-5" />
          </button>
        ) : null}
      </div>
    </div>
  )
}
