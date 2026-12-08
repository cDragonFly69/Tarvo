import { useEffect, useState } from 'react'
import type { StudioImageSummary } from '../../../../shared/tavro-tools/image-studio-contract'
import { displayToolError } from './tavro-tool-error-message'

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
