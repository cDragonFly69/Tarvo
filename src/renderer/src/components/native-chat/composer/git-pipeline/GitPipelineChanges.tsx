import type { GitPipelineSnapshot } from '../../../../../../shared/git/pipeline/git-pipeline-types'
import type { Translate } from '@/i18n/use-translate'
import { GitPipelineDiffBar } from './GitPipelineDiffBar'
import { formatSignedDiff } from './git-pipeline-format'

const STATUS_CLASS: Record<string, string> = {
  M: 'text-amber-600',
  A: 'text-emerald-600',
  D: 'text-red-600',
  R: 'text-sky-600',
  '?': 'text-muted-foreground'
}

export function GitPipelineChanges({
  snapshot,
  t,
  onViewAll
}: {
  snapshot: GitPipelineSnapshot
  t: Translate
  onViewAll: () => void
}): React.JSX.Element {
  return (
    <section className="mt-3">
      <div className="mb-1 flex items-baseline gap-2">
        <h3 className="text-xs font-medium text-foreground">
          {t('gitPipeline.changes', 'Changes')}
        </h3>
        <span className="text-2xs text-muted-foreground">{snapshot.uncommittedFiles}</span>
        <span className="font-mono text-2xs text-emerald-600">+{snapshot.insertions}</span>
        <span className="font-mono text-2xs text-red-600">-{snapshot.deletions}</span>
        <button
          type="button"
          className="ml-auto text-2xs text-muted-foreground hover:text-foreground"
          onClick={onViewAll}
        >
          {t('gitPipeline.viewAll', 'View all')}
        </button>
      </div>
      <ul className="space-y-0.5">
        {snapshot.changes.map((change) => (
          <li key={change.path} className="flex min-w-0 items-center gap-2 text-xs">
            <span
              className={`w-3 shrink-0 font-mono text-2xs ${STATUS_CLASS[change.status] ?? ''}`}
            >
              {change.status}
            </span>
            <span className="min-w-0 truncate">
              <span className="text-foreground">{change.fileName}</span>
              {change.dirPath ? (
                <span className="ml-1.5 text-2xs text-muted-foreground">{change.dirPath}</span>
              ) : null}
            </span>
            <span className="ml-auto shrink-0 font-mono text-2xs text-muted-foreground">
              {formatSignedDiff(change.insertions, change.deletions)}
            </span>
            <GitPipelineDiffBar insertions={change.insertions} deletions={change.deletions} />
          </li>
        ))}
      </ul>
      {snapshot.remainingCount > 0 ? (
        <button
          type="button"
          className="mt-1 text-2xs text-muted-foreground hover:text-foreground"
          onClick={onViewAll}
        >
          {t('gitPipeline.moreFiles', '{{count}} more', { count: snapshot.remainingCount })}
        </button>
      ) : null}
    </section>
  )
}
