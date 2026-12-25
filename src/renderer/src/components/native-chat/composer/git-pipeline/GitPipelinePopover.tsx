import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, GitBranch, RefreshCw, Upload, X } from 'lucide-react'
import type { GitPipelineSnapshot } from '../../../../../../shared/git/pipeline/git-pipeline-types'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { GitPipelineChanges } from './GitPipelineChanges'
import { GitPipelineHistory, GitPipelinePullRequestCard } from './GitPipelineHistory'
import { GitPipelineNodes, pipelineNodes } from './GitPipelineNodes'
import { formatPipelineMonthDay, formatSignedDiff } from './git-pipeline-format'

type Anchor = { left: number; bottom: number; width: number }

export function GitPipelinePopover({
  open,
  anchorRef,
  snapshot,
  loading,
  error,
  onOpenChange,
  onRefresh,
  onViewAll,
  onCommit,
  onCommitAndPush,
  onPull,
  onOpenPullRequest
}: {
  open: boolean
  anchorRef: React.RefObject<HTMLElement | null>
  snapshot: GitPipelineSnapshot | null
  loading: boolean
  error: string | null
  onOpenChange: (open: boolean) => void
  onRefresh: () => void
  onViewAll: () => void
  onCommit: () => void
  onCommitAndPush: () => void
  onPull: () => void
  onOpenPullRequest: () => void
}): React.JSX.Element | null {
  const t = useTranslate()
  const locale = useIntlLocale()
  const panelRef = useRef<HTMLDivElement>(null)
  const [anchor, setAnchor] = useState<Anchor | null>(null)
  const clean = snapshot !== null && snapshot.uncommittedFiles === 0

  useLayoutEffect(() => {
    if (!open) {
      return
    }
    const place = (): void => {
      const rect = anchorRef.current?.getBoundingClientRect()
      const width = Math.min(400, window.innerWidth - 24)
      const center = rect ? rect.left + rect.width / 2 : window.innerWidth / 2
      const left = Math.min(window.innerWidth - width - 12, Math.max(12, center - width / 2))
      const bottom = rect ? window.innerHeight - rect.top + 8 : 72
      setAnchor({ left, bottom, width })
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [anchorRef, open])

  useEffect(() => {
    if (!open) {
      return
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onOpenChange(false)
      }
    }
    const onPointer = (event: PointerEvent): void => {
      const target = event.target
      if (!(target instanceof Node)) {
        return
      }
      if (panelRef.current?.contains(target) || anchorRef.current?.contains(target)) {
        return
      }
      onOpenChange(false)
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onPointer)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onPointer)
    }
  }, [anchorRef, onOpenChange, open])

  if (!open || typeof document === 'undefined') {
    return null
  }

  const subtitle = snapshot?.baseBranch
    ? snapshot.lastFetchedAtMs
      ? t('gitPipeline.subtitle', 'Branched from {{base}} · fetched {{date}}', {
          base: snapshot.baseBranch,
          date: formatPipelineMonthDay(snapshot.lastFetchedAtMs, locale)
        })
      : t('gitPipeline.subtitleNoFetch', 'Branched from {{base}}', { base: snapshot.baseBranch })
    : null
  const nodes = snapshot ? pipelineNodes(snapshot, locale, t, onPull) : []

  return createPortal(
    <div
      ref={panelRef}
      role="dialog"
      aria-label={t('gitPipeline.dialog', 'Git branch status')}
      data-git-pipeline-popover=""
      className="scrollbar-sleek fixed z-[80] max-h-[min(640px,calc(100vh-6rem))] overflow-y-auto rounded-2xl border border-border bg-popover p-3 text-popover-foreground shadow-xl"
      style={
        anchor
          ? { left: anchor.left, bottom: anchor.bottom, width: anchor.width }
          : { left: 12, bottom: 72, width: 380 }
      }
    >
      <header className="flex items-start gap-2">
        <GitBranch className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">
            {snapshot?.branch || t('gitPipeline.branchUnknown', 'Branch')}
          </div>
          {subtitle ? (
            <div className="truncate text-2xs text-muted-foreground">{subtitle}</div>
          ) : null}
        </div>
        <button
          type="button"
          className="rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
          aria-label={t('gitPipeline.refresh', 'Refresh')}
          onClick={onRefresh}
        >
          <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />
        </button>
        <button
          type="button"
          className="rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
          aria-label={t('gitPipeline.openPanel', 'Open the branch panel')}
          onClick={onViewAll}
        >
          <Upload className="size-3.5 -rotate-45" />
        </button>
        <button
          type="button"
          data-git-pipeline-close=""
          className="rounded-md p-1 text-foreground hover:bg-accent"
          aria-label={t('gitPipeline.close', 'Close')}
          onClick={() => onOpenChange(false)}
        >
          <X className="size-4" />
        </button>
      </header>
      {error ? <p className="mt-3 text-xs text-destructive">{error}</p> : null}
      {snapshot?.unavailableReason ? (
        <p className="mt-3 text-xs text-muted-foreground">
          {t(
            'gitPipeline.notGitRepository',
            'This folder is not a Git repository, so branch and commit actions are unavailable.'
          )}
        </p>
      ) : snapshot ? (
        <>
          <div className="mt-3">
            <GitPipelineNodes nodes={nodes} />
          </div>
          <section className="mt-3 rounded-xl bg-muted/50 px-3 py-2.5">
            <div className="flex items-center gap-2 text-sm font-medium">
              <Check className="size-3.5 text-muted-foreground" aria-hidden="true" />
              {clean
                ? t('gitPipeline.clean', 'Worktree is clean')
                : t('gitPipeline.commitCard', 'Commit changes in {{count}} files', {
                    count: snapshot.uncommittedFiles
                  })}
            </div>
            <div className="mt-0.5 pl-5 font-mono text-xs">
              <span className="text-emerald-600">+{snapshot.insertions}</span>{' '}
              <span className="text-red-600">-{snapshot.deletions}</span>
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={clean}
                className="h-8 rounded-lg bg-sky-100 text-sm font-medium text-sky-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-sky-500/20 dark:text-sky-200"
                onClick={onCommit}
              >
                {t('gitPipeline.commit', 'Commit…')}
              </button>
              <button
                type="button"
                disabled={clean}
                className="h-8 rounded-lg bg-background text-sm text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                onClick={onCommitAndPush}
              >
                {t('gitPipeline.commitPush', 'Commit and push')}
              </button>
            </div>
          </section>
          <GitPipelineChanges snapshot={snapshot} t={t} onViewAll={onViewAll} />
          <GitPipelinePullRequestCard
            snapshot={snapshot}
            locale={locale}
            t={t}
            onOpen={onOpenPullRequest}
          />
          <GitPipelineHistory snapshot={snapshot} locale={locale} t={t} />
        </>
      ) : loading ? (
        <p className="mt-3 text-xs text-muted-foreground">
          {t('gitPipeline.loading', 'Reading Git status…')}
        </p>
      ) : null}
      <span className="sr-only">
        {snapshot ? formatSignedDiff(snapshot.insertions, snapshot.deletions) : ''}
      </span>
    </div>,
    document.body
  )
}
