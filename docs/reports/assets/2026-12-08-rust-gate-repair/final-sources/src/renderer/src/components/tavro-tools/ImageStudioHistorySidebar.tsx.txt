import { Image as ImageIcon, Search, Trash2 } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import type { ImageStudioJob } from '../../../../shared/tavro-tools/image-studio-contract'
import { isImageJobActive } from './ImageStudioResults'
import { useStudioImageUrl } from './use-studio-image-url'
import { imageJobLabel } from './tavro-tool-labels'

function HistoryRow({
  job,
  active,
  onSelect,
  onDelete
}: {
  job: ImageStudioJob
  active: boolean
  onSelect: () => void
  onDelete: () => void
}) {
  const t = useTranslate()
  const { url } = useStudioImageUrl(job.id, job.images[0])
  return (
    <div
      className={cn(
        'group flex items-center gap-2.5 rounded-lg border px-2 py-2 transition-colors',
        active
          ? 'border-border bg-accent/80 text-foreground'
          : 'border-transparent hover:bg-accent/40 text-muted-foreground'
      )}
    >
      <button
        type="button"
        onClick={onSelect}
        className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
      >
        <div className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border/60 bg-muted/40">
          {url ? (
            <img src={url} alt="" className="size-full object-cover" />
          ) : (
            <ImageIcon className="size-4 text-muted-foreground/70" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-xs font-medium text-foreground">{job.prompt}</div>
          <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <span>{imageJobLabel(t, job.state)}</span>
            <span>·</span>
            <span className="tabular-nums">
              {job.images.length}/{job.count}
            </span>
          </div>
        </div>
      </button>
      {!isImageJobActive(job) ? (
        <button
          type="button"
          title={t(
            'auto.components.tavro.tools.ImageStudioHistorySidebar.4fe384565c',
            'Delete batch'
          )}
          onClick={onDelete}
          className="rounded p-1 text-muted-foreground opacity-0 transition-opacity hover:bg-destructive/15 hover:text-destructive group-hover:opacity-100"
        >
          <Trash2 className="size-3.5" />
        </button>
      ) : null}
    </div>
  )
}

export function ImageStudioHistorySidebar({
  jobs,
  totalCount,
  activeJobId,
  searchQuery,
  onSearchChange,
  onSelectJob,
  onDeleteJob
}: {
  jobs: readonly ImageStudioJob[]
  totalCount: number
  activeJobId: string | undefined
  searchQuery: string
  onSearchChange: (next: string) => void
  onSelectJob: (id: string) => void
  onDeleteJob: (id: string) => void
}) {
  const t = useTranslate()
  return (
    <aside className="flex w-64 shrink-0 flex-col border-r border-border/60 bg-sidebar">
      <div className="p-2.5">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={t(
              'auto.components.tavro.tools.ImageStudioHistorySidebar.e77d18bbb4',
              'Search previous prompts…'
            )}
            className="h-8 pl-8 text-xs"
          />
        </div>
      </div>
      <div className="scrollbar-sleek flex-1 space-y-1 overflow-y-auto px-2 pb-3">
        {jobs.length === 0 ? (
          <p className="px-2 py-6 text-center text-xs text-muted-foreground">
            {totalCount > 0
              ? t(
                  'auto.components.tavro.tools.ImageStudioHistorySidebar.d3a60e1b4e',
                  'No matching history'
                )
              : t(
                  'auto.components.tavro.tools.ImageStudioHistorySidebar.0d5c5f21fc',
                  'No image generation history'
                )}
          </p>
        ) : (
          jobs.map((item) => (
            <HistoryRow
              key={item.id}
              job={item}
              active={activeJobId === item.id}
              onSelect={() => onSelectJob(item.id)}
              onDelete={() => onDeleteJob(item.id)}
            />
          ))
        )}
      </div>
    </aside>
  )
}
