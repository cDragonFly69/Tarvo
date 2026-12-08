import type { ImageStudioJob } from '../../../../shared/tavro-tools/image-studio-contract'

export function filterImageStudioJobs(
  jobs: ImageStudioJob[] | null,
  query: string
): ImageStudioJob[] {
  const list = jobs ?? []
  const q = query.trim().toLowerCase()
  if (!q) {
    return list
  }
  return list.filter(
    (item) =>
      item.prompt.toLowerCase().includes(q) || (item.model?.toLowerCase().includes(q) ?? false)
  )
}
