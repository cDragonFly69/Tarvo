import type { GitPipelineSnapshot } from '../../../../../../shared/git/pipeline/git-pipeline-types'
import type { Translate } from '@/i18n/use-translate'
import { formatPipelineMonthDay } from './git-pipeline-format'

type NodeTone = 'amber' | 'blue' | 'olive' | 'green' | 'red' | 'gray' | 'purple'

type PipelineNode = {
  id: string
  badge: string
  label: string
  detail: string
  tone: NodeTone
  onClick?: () => void
}

const TONE_CLASS: Record<NodeTone, string> = {
  amber: 'bg-[#e0a106] text-white',
  blue: 'bg-[#3b82f6] text-white',
  olive: 'bg-[#c4a035] text-white',
  green: 'bg-[#1f9d55] text-white',
  red: 'bg-[#e5484d] text-white',
  gray: 'bg-[#9aa1ab] text-white',
  purple: 'bg-[#7c5cbf] text-white'
}

function reviewCopy(
  snapshot: GitPipelineSnapshot,
  t: Translate
): { label: string; detail: string; tone: NodeTone } {
  const pr = snapshot.pullRequest
  if (!pr) {
    return {
      label: t('gitPipeline.node.prMissing', 'No PR'),
      detail: t('gitPipeline.review.none', 'No pull request'),
      tone: 'gray'
    }
  }
  const label = t('gitPipeline.node.pr', 'PR #{{number}}', { number: pr.number })
  if (pr.review === 'changes') {
    return { label, detail: t('gitPipeline.review.changes', 'Changes requested'), tone: 'red' }
  }
  if (pr.review === 'approved') {
    return { label, detail: t('gitPipeline.review.approved', 'Approved'), tone: 'green' }
  }
  return { label, detail: t('gitPipeline.review.pending', 'Waiting for review'), tone: 'gray' }
}

export function pipelineNodes(
  snapshot: GitPipelineSnapshot,
  locale: string,
  t: Translate,
  onPull: () => void
): PipelineNode[] {
  const review = reviewCopy(snapshot, t)
  const merged = snapshot.pullRequest?.state === 'merged'
  const mergedDetail =
    merged && snapshot.pullRequest?.updatedAtMs
      ? formatPipelineMonthDay(snapshot.pullRequest.updatedAtMs, locale)
      : t('gitPipeline.node.notMerged', 'Not merged')
  return [
    {
      id: 'uncommitted',
      badge: String(snapshot.uncommittedFiles),
      label: t('gitPipeline.node.uncommitted', 'Uncommitted'),
      detail: t('gitPipeline.files', '{{count}} files', { count: snapshot.uncommittedFiles }),
      tone: 'amber'
    },
    {
      id: 'unpushed',
      badge: String(snapshot.unpushedCommits),
      label: t('gitPipeline.node.unpushed', 'Not pushed'),
      detail: t('gitPipeline.commits', '{{count}} commits', { count: snapshot.unpushedCommits }),
      tone: 'blue'
    },
    {
      id: 'behind',
      badge: String(snapshot.behindCommits),
      label: t('gitPipeline.node.behind', 'To pull'),
      detail: t('gitPipeline.commits', '{{count}} commits', { count: snapshot.behindCommits }),
      tone: 'olive',
      ...(snapshot.behindCommits > 0 ? { onClick: onPull } : {})
    },
    {
      id: 'pr',
      badge: snapshot.pullRequest ? '✓' : '–',
      label: review.label,
      detail: review.detail,
      tone: review.tone
    },
    {
      id: 'merged',
      badge: merged ? '✓' : '·',
      label: t('gitPipeline.node.merged', 'Merged'),
      detail: mergedDetail,
      tone: 'purple'
    }
  ]
}

export function GitPipelineNodes({ nodes }: { nodes: PipelineNode[] }): React.JSX.Element {
  return (
    <ol className="grid grid-cols-5 gap-0 px-1">
      {nodes.map((node, index) => {
        const body = (
          <>
            <span className="relative flex h-8 items-center justify-center">
              {index < nodes.length - 1 ? (
                <span className="absolute left-1/2 top-1/2 h-px w-full bg-border" />
              ) : null}
              <span
                className={`relative z-[1] flex size-7 items-center justify-center rounded-full text-2xs font-semibold ${TONE_CLASS[node.tone]}`}
              >
                {node.badge}
              </span>
            </span>
            <span className="mt-1 block truncate text-2xs font-medium text-foreground">
              {node.label}
            </span>
            <span className="block truncate text-3xs text-muted-foreground">{node.detail}</span>
          </>
        )
        return (
          <li key={node.id} data-git-pipeline-node={node.id} className="min-w-0 text-center">
            {node.onClick ? (
              <button type="button" className="w-full min-w-0" onClick={node.onClick}>
                {body}
              </button>
            ) : (
              body
            )}
          </li>
        )
      })}
    </ol>
  )
}
