import type { GitPipelineSnapshot } from '../../../../../../shared/git/pipeline/git-pipeline-types'
import type { Translate } from '@/i18n/use-translate'
import { formatPipelineCommitWhen, formatPipelineMonthDay } from './git-pipeline-format'

function prStateLabel(state: string, t: Translate): string {
  if (state === 'merged') {
    return t('gitPipeline.prState.merged', 'Merged')
  }
  if (state === 'draft') {
    return t('gitPipeline.prState.draft', 'Draft')
  }
  if (state === 'closed') {
    return t('gitPipeline.prState.closed', 'Closed')
  }
  return t('gitPipeline.prState.open', 'In progress')
}

export function GitPipelinePullRequestCard({
  snapshot,
  locale,
  t,
  onOpen
}: {
  snapshot: GitPipelineSnapshot
  locale: string
  t: Translate
  onOpen: () => void
}): React.JSX.Element {
  const pr = snapshot.pullRequest
  return (
    <section className="mt-3">
      <div className="mb-1 flex items-center gap-2">
        <h3 className="text-xs font-medium text-foreground">
          {t('gitPipeline.pullRequest', 'Pull request')}
        </h3>
        {pr ? (
          <button
            type="button"
            className="ml-auto text-2xs text-muted-foreground hover:text-foreground"
            onClick={onOpen}
          >
            {t('gitPipeline.openGitHub', 'Open on GitHub')}
          </button>
        ) : null}
      </div>
      {pr ? (
        <div className="rounded-lg bg-muted/50 px-2.5 py-2">
          <div className="flex items-center gap-2 text-xs">
            <span className="font-medium text-foreground">#{pr.number}</span>
            <span className="rounded-full bg-background px-1.5 py-0.5 text-3xs text-muted-foreground">
              {prStateLabel(pr.state, t)}
            </span>
            {pr.updatedAtMs ? (
              <span className="ml-auto text-2xs text-muted-foreground">
                {pr.state === 'merged'
                  ? t('gitPipeline.mergedOn', 'Merged {{date}}', {
                      date: formatPipelineMonthDay(pr.updatedAtMs, locale)
                    })
                  : formatPipelineMonthDay(pr.updatedAtMs, locale)}
              </span>
            ) : null}
          </div>
          <p className="mt-0.5 truncate text-xs text-foreground">{pr.title}</p>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          {t('gitPipeline.review.none', 'No pull request')}
        </p>
      )}
    </section>
  )
}

export function GitPipelineHistory({
  snapshot,
  locale,
  t
}: {
  snapshot: GitPipelineSnapshot
  locale: string
  t: Translate
}): React.JSX.Element {
  const listedLocal = snapshot.commits.filter((commit) => commit.isLocalOnly).length
  const moreLocal = Math.max(0, snapshot.localOnlyCount - listedLocal)
  const remote = snapshot.remoteName || t('gitPipeline.remoteFallback', 'The remote')
  return (
    <section className="mt-3">
      <div className="mb-1 flex items-baseline gap-2">
        <h3 className="text-xs font-medium text-foreground">
          {t('gitPipeline.history', '{{count}} on this branch', { count: snapshot.commits.length })}
        </h3>
        <span className="ml-auto text-2xs text-muted-foreground">
          {t('gitPipeline.newestFirst', 'Newest first')}
        </span>
      </div>
      {snapshot.behindCommits > 0 ? (
        <p className="mb-1 flex items-center gap-2 text-xs text-muted-foreground">
          <span className="size-2.5 rounded-full border border-amber-500" />
          <span className="min-w-0 truncate">
            {t('gitPipeline.remoteNew', '{{remote}} has {{count}} new commits', {
              remote,
              count: snapshot.behindCommits
            })}
          </span>
          <span className="ml-auto shrink-0">{t('gitPipeline.notPulled', 'Not pulled yet')}</span>
        </p>
      ) : null}
      <ul className="space-y-1">
        {snapshot.commits.map((commit) => (
          <li key={commit.sha} className="flex min-w-0 items-center gap-2 text-xs">
            <span className="size-2.5 shrink-0 rounded-full border border-sky-500" />
            <span className="min-w-0 flex-1 truncate text-foreground">{commit.subject}</span>
            <span className="shrink-0 text-2xs text-muted-foreground">
              {formatPipelineCommitWhen(commit.committedAtMs, locale, t)}
            </span>
          </li>
        ))}
      </ul>
      {moreLocal > 0 ? (
        <p className="mt-1 text-2xs text-muted-foreground">
          {t('gitPipeline.moreLocal', '{{count}} more local commits', { count: moreLocal })}
        </p>
      ) : null}
      {snapshot.localOnlyCount > 0 ? (
        <p className="mt-1 text-2xs text-muted-foreground">
          {t('gitPipeline.localOnly', '{{count}} above are only on this computer', {
            count: snapshot.localOnlyCount
          })}
        </p>
      ) : null}
    </section>
  )
}
