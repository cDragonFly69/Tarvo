import { useCallback, useEffect, useRef, useState } from 'react'
import { GitBranch } from 'lucide-react'
import type { GitPipelineSnapshot } from '../../../../../../shared/git/pipeline/git-pipeline-types'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { openAppHttpLink } from '@/lib/browser/navigation/app-http-link-open'
import { GitPipelinePopover } from './GitPipelinePopover'
import { publishGitPipelineIntent, type GitPipelinePanelIntent } from './git-pipeline-panel-intent'

async function loadSnapshot(worktreePath: string): Promise<GitPipelineSnapshot> {
  return window.api.git.getPipelineSnapshot({ worktreePath, changeLimit: 8, commitLimit: 12 })
}

function sanitizePipelineError(cause: unknown, t: ReturnType<typeof useTranslate>): string {
  const raw = cause instanceof Error ? cause.message : ''
  if (/access denied|unknown repository|not a git repository/i.test(raw)) {
    return t(
      'gitPipeline.notGitRepository',
      'This folder is not a Git repository, so branch and commit actions are unavailable.'
    )
  }
  if (!raw || /error invoking remote method/i.test(raw)) {
    return t('gitPipeline.loadFailed', 'Could not read Git status')
  }
  return raw
}

export function GitPipelineTrigger({
  worktreePath,
  branchName
}: {
  worktreePath: string
  branchName?: string
}): React.JSX.Element | null {
  const t = useTranslate()
  const buttonRef = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [snapshot, setSnapshot] = useState<GitPipelineSnapshot | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const request = useRef(0)

  const reload = useCallback(async (): Promise<void> => {
    if (!window.api?.git?.getPipelineSnapshot) {
      return
    }
    const id = request.current + 1
    request.current = id
    setLoading(true)
    await (async () => {
      try {
        const next = await loadSnapshot(worktreePath)
        if (request.current !== id) {
          return
        }
        setSnapshot(next)
        setError(null)
      } catch (cause) {
        if (request.current !== id) {
          return
        }
        setError(sanitizePipelineError(cause, t))
      }
    })().finally(() => {
      if (request.current === id) {
        setLoading(false)
      }
    })
  }, [t, worktreePath])

  useEffect(() => {
    void reload()
  }, [reload])

  const openPanel = (intent: GitPipelinePanelIntent | null): void => {
    setOpen(false)
    useAppStore.getState().setRightSidebarTab('source-control')
    useAppStore.getState().setRightSidebarOpen(true)
    if (intent) {
      publishGitPipelineIntent(intent)
    }
  }

  if (snapshot?.unavailableReason && !open) {
    return null
  }

  const branch = snapshot?.branch || branchName || t('gitPipeline.branchUnknown', 'Branch')
  const ahead = snapshot?.unpushedCommits
  const behind = snapshot?.behindCommits

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        data-git-pipeline-trigger=""
        aria-expanded={open}
        aria-haspopup="dialog"
        title={branch}
        className="inline-flex h-6 min-w-0 max-w-64 shrink items-center gap-1 rounded-md px-1 text-xs text-chat-foreground-faint tabular-nums hover:bg-accent/60 hover:text-chat-foreground"
        onClick={() => {
          setOpen((value) => !value)
          void reload()
        }}
      >
        <GitBranch className="size-3 shrink-0" aria-hidden="true" />
        <span className={branchName ? 'sr-only' : 'min-w-0 truncate'}>{branch}</span>
        {ahead !== undefined && ahead > 0 ? <span className="shrink-0">↑{ahead}</span> : null}
        {behind !== undefined && behind > 0 ? <span className="shrink-0">↓{behind}</span> : null}
      </button>
      <GitPipelinePopover
        open={open}
        anchorRef={buttonRef}
        snapshot={snapshot}
        loading={loading}
        error={error}
        onOpenChange={setOpen}
        onRefresh={() => void reload()}
        onViewAll={() => openPanel(null)}
        onCommit={() => openPanel('focus-commit')}
        onCommitAndPush={() => openPanel('commit-push')}
        onPull={() => openPanel('pull')}
        onOpenPullRequest={() => {
          const url = snapshot?.pullRequest?.url
          if (url) {
            openAppHttpLink(url)
          }
        }}
      />
    </>
  )
}
