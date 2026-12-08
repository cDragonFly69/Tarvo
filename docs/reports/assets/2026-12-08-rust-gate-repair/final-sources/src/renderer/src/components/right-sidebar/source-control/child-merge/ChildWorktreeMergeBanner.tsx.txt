import React, { useCallback, useEffect, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  GitMerge,
  Loader2,
  RefreshCw,
  SlidersHorizontal
} from 'lucide-react'
import { useAppStore } from '@/store/index'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { toast } from 'sonner'
import { getWorktreeExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import {
  formatChildMergeBlockReason,
  type ChildMergeBlockReason,
  type ChildWorktreeAutoMergeRule,
  type ChildWorktreeMergePreflightResult,
  type ChildWorktreeMergeStrategy
} from '../../../../../../shared/workspace/review/child-worktree-merge-types'
import { selectWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'
import { getIndexedWorktreeById } from '@/store/slices/worktrees/listing/worktree-catalog-index'
import { branchDisplayName } from '@/components/sidebar/workspace-card/identity/worktree-branch-display'
import {
  inspectRuntimeChildWorktreeMerge,
  mergeRuntimeChildWorktree
} from '@/runtime/source-control/git/child-worktree-merge-client'
import {
  recordChildWorktreeAutoMergeEvaluation,
  setChildWorktreeAutoMergeRule,
  useChildWorktreeAutoMergeEvaluation,
  useChildWorktreeAutoMergeRule
} from '@/lib/workspace/review/child-worktree-auto-merge-settings'
import { useTranslate } from '@/i18n/use-translate'

export type ChildWorktreeMergeBannerViewProps = {
  parentName: string
  parentBranch: string | null
  workspaceStatus: string | undefined
  preflight: ChildWorktreeMergePreflightResult | null
  strategy: ChildWorktreeMergeStrategy
  merging: boolean
  inspecting: boolean
  autoMergeRule: ChildWorktreeAutoMergeRule
  blockedReasons: readonly ChildMergeBlockReason[]
  lastError: string | null
  onChangeStrategy: (strategy: ChildWorktreeMergeStrategy) => void
  onRefreshPreflight: () => void
  onMerge: () => void
  onUpdateAutoMergeRule: (patch: Partial<ChildWorktreeAutoMergeRule>) => void
}

/** Quiet, monochrome banner in source control for reviewing and merging a child worktree back to its parent. */
export function ChildWorktreeMergeBannerView({
  parentName,
  parentBranch,
  workspaceStatus,
  preflight,
  strategy,
  merging,
  inspecting,
  autoMergeRule,
  blockedReasons,
  lastError,
  onChangeStrategy,
  onRefreshPreflight,
  onMerge,
  onUpdateAutoMergeRule
}: ChildWorktreeMergeBannerViewProps): React.JSX.Element {
  const t = useTranslate()
  const isInReview = workspaceStatus === 'in-review'
  const isCompleted = workspaceStatus === 'completed'
  const canMerge = Boolean(preflight?.ok && preflight.commitsAhead > 0 && !merging)

  return (
    <div
      data-slot="child-worktree-merge-banner"
      className="border-b border-border bg-card/70 px-3 py-2 text-xs"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <GitMerge className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate font-medium text-foreground">
            {t(
              'auto.components.right.sidebar.source.control.child.merge.ChildWorktreeMergeBanner.b4bbcfb55f',
              'Child workspace review'
            )}
          </span>
          {isInReview ? (
            <Badge variant="secondary" className="text-2xs font-normal">
              {t(
                'auto.components.right.sidebar.source.control.child.merge.ChildWorktreeMergeBanner.8fe82af53e',
                'Awaiting review'
              )}
            </Badge>
          ) : isCompleted ? (
            <Badge variant="outline" className="gap-1 text-2xs font-normal text-muted-foreground">
              <CheckCircle2 className="size-3" />
              {t(
                'auto.components.right.sidebar.source.control.child.merge.ChildWorktreeMergeBanner.d05678459c',
                'Completed'
              )}
            </Badge>
          ) : null}
        </div>
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={t(
              'auto.components.right.sidebar.source.control.child.merge.ChildWorktreeMergeBanner.9d69ed25fc',
              'Refresh merge checks'
            )}
            disabled={inspecting || merging}
            onClick={onRefreshPreflight}
          >
            <RefreshCw className={inspecting ? 'size-3 animate-spin' : 'size-3'} />
          </Button>
          <Popover>
            <PopoverTrigger asChild>
              <Button type="button" variant="ghost" size="xs" className="h-6 px-1.5 text-2xs">
                <SlidersHorizontal className="size-3" />
                {autoMergeRule.enabled
                  ? t(
                      'auto.components.right.sidebar.source.control.child.merge.ChildWorktreeMergeBanner.3b3653540a',
                      'Auto-merge enabled'
                    )
                  : t(
                      'auto.components.right.sidebar.source.control.child.merge.ChildWorktreeMergeBanner.f504c8ee23',
                      'Auto-merge rules'
                    )}
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-72 space-y-3 p-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="font-medium text-foreground">
                    {t(
                      'auto.components.right.sidebar.source.control.child.merge.ChildWorktreeMergeBanner.d5e1429e49',
                      'Auto-merge child workspace'
                    )}
                  </div>
                  <div className="text-2xs text-muted-foreground">
                    {t(
                      'auto.components.right.sidebar.source.control.child.merge.ChildWorktreeMergeBanner.09c238bed9',
                      'Merge into the parent workspace when complete and all checks pass'
                    )}
                  </div>
                </div>
                <Switch
                  checked={autoMergeRule.enabled}
                  onCheckedChange={(enabled) => onUpdateAutoMergeRule({ enabled })}
                />
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-border pt-2">
                <span className="text-2xs text-muted-foreground">
                  {t(
                    'auto.components.right.sidebar.source.control.child.merge.ChildWorktreeMergeBanner.a55f88c57a',
                    'Require validation tests to pass'
                  )}
                </span>
                <Switch
                  checked={autoMergeRule.requireVerificationPass}
                  onCheckedChange={(requireVerificationPass) =>
                    onUpdateAutoMergeRule({ requireVerificationPass })
                  }
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-2xs text-muted-foreground">
                  {t(
                    'auto.components.right.sidebar.source.control.child.merge.ChildWorktreeMergeBanner.b21a85af1a',
                    'Require clean parent and child worktrees'
                  )}
                </span>
                <Switch
                  checked={autoMergeRule.requireCleanParent && autoMergeRule.requireCleanChild}
                  onCheckedChange={(clean) =>
                    onUpdateAutoMergeRule({ requireCleanParent: clean, requireCleanChild: clean })
                  }
                />
              </div>
            </PopoverContent>
          </Popover>
        </div>
      </div>

      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-2xs text-muted-foreground">
        <span className="truncate">
          {t(
            'auto.components.right.sidebar.source.control.child.merge.ChildWorktreeMergeBanner.ccf8ac9f59',
            'Parent workspace:'
          )}
          <span className="font-medium text-foreground">{parentName}</span>
        </span>
        {parentBranch ? <span className="truncate font-mono">({parentBranch})</span> : null}
        {preflight ? (
          <span className="ml-auto tabular-nums">
            {preflight.commitsAhead > 0
              ? t(
                  'auto.components.right.sidebar.source.control.child.merge.ChildWorktreeMergeBanner.b44fcaaac2',
                  'Ahead by {{value0}} commits',
                  { value0: preflight.commitsAhead }
                )
              : t(
                  'auto.components.right.sidebar.source.control.child.merge.ChildWorktreeMergeBanner.641058fd38',
                  'No new commits'
                )}
          </span>
        ) : null}
      </div>

      <div className="mt-2 flex items-center gap-1.5">
        <Select
          value={strategy}
          onValueChange={(value) => onChangeStrategy(value as ChildWorktreeMergeStrategy)}
          disabled={merging}
        >
          <SelectTrigger className="h-7 w-28 text-2xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="merge">
              {t(
                'auto.components.right.sidebar.source.control.child.merge.ChildWorktreeMergeBanner.9ac8ba8703',
                'Merge'
              )}
            </SelectItem>
            <SelectItem value="ff-only">
              {t(
                'auto.components.right.sidebar.source.control.child.merge.ChildWorktreeMergeBanner.238b35a5c8',
                'Fast-forward only'
              )}
            </SelectItem>
            <SelectItem value="squash">
              {t(
                'auto.components.right.sidebar.source.control.child.merge.ChildWorktreeMergeBanner.7e8dcc373a',
                'Squash merge'
              )}
            </SelectItem>
          </SelectContent>
        </Select>
        <Button
          type="button"
          variant="default"
          size="xs"
          className="h-7 flex-1 text-2xs"
          disabled={!canMerge}
          onClick={onMerge}
        >
          {merging ? <Loader2 className="size-3 animate-spin" /> : <GitMerge className="size-3" />}
          {t(
            'auto.components.right.sidebar.source.control.child.merge.ChildWorktreeMergeBanner.004efb6fb2',
            'Merge into parent workspace'
          )}
        </Button>
      </div>

      {blockedReasons.length > 0 || lastError ? (
        <div className="mt-2 space-y-1 rounded-md border border-border bg-background/70 px-2 py-1.5 text-2xs text-muted-foreground">
          {blockedReasons.map((reason) => (
            <div key={reason} className="flex items-start gap-1.5">
              <AlertTriangle className="mt-0.5 size-3 shrink-0 text-muted-foreground" />
              <span>{formatChildMergeBlockReason(reason)}</span>
            </div>
          ))}
          {lastError ? <div className="break-words text-destructive">{lastError}</div> : null}
        </div>
      ) : null}
    </div>
  )
}

export function ChildWorktreeMergeBanner({
  worktreeId,
  onMerged
}: {
  worktreeId: string
  onMerged?: () => void
}): React.JSX.Element | null {
  const t = useTranslate()
  const worktreesByRepo = useAppStore((s) => selectWorktreesByRepo(s))
  const lineage = useAppStore((s) => s.worktreeLineageById[worktreeId])
  const repos = useAppStore((s) => s.repos)
  const updateWorktreeMeta = useAppStore((s) => s.updateWorktreeMeta)

  const childWorktree = getIndexedWorktreeById(worktreesByRepo, worktreeId)
  const parentWorktree = lineage?.parentWorktreeId
    ? getIndexedWorktreeById(worktreesByRepo, lineage.parentWorktreeId)
    : undefined
  const repo = childWorktree ? repos.find((r) => r.id === childWorktree.repoId) : undefined

  const autoMergeRule = useChildWorktreeAutoMergeRule(childWorktree?.repoId ?? '', worktreeId)
  const evaluation = useChildWorktreeAutoMergeEvaluation(worktreeId)
  const [strategy, setStrategy] = useState<ChildWorktreeMergeStrategy>(autoMergeRule.strategy)
  const [preflight, setPreflight] = useState<ChildWorktreeMergePreflightResult | null>(null)
  const [inspecting, setInspecting] = useState(false)
  const [merging, setMerging] = useState(false)
  const [mergeError, setMergeError] = useState<string | null>(null)

  const refreshPreflight = useCallback(async () => {
    if (!childWorktree || !parentWorktree) {
      return
    }
    setInspecting(true)
    return (async () => {
      const hostId = getWorktreeExecutionHostId(childWorktree, repo)
      const result = await inspectRuntimeChildWorktreeMerge({
        hostId,
        parentWorktreePath: parentWorktree.path,
        childWorktreePath: childWorktree.path,
        connectionId: repo?.connectionId ?? undefined
      })
      setPreflight(result)
    })().finally(() => {
      setInspecting(false)
    })
  }, [childWorktree, parentWorktree, repo])

  useEffect(() => {
    void refreshPreflight()
  }, [refreshPreflight])

  if (!childWorktree || !parentWorktree) {
    return null
  }

  const handleMerge = async (): Promise<void> => {
    setMerging(true)
    setMergeError(null)
    return (async () => {
      const hostId = getWorktreeExecutionHostId(childWorktree, repo)
      const result = await mergeRuntimeChildWorktree({
        hostId,
        parentWorktreePath: parentWorktree.path,
        childWorktreePath: childWorktree.path,
        strategy,
        abortOnConflict: false,
        connectionId: repo?.connectionId ?? undefined
      })
      if (result.ok) {
        recordChildWorktreeAutoMergeEvaluation(worktreeId, {
          blockedReasons: [],
          lastMergedCommit: result.mergedCommit
        })
        await updateWorktreeMeta(worktreeId, { workspaceStatus: 'completed' })
        toast.success(
          t(
            'auto.components.right.sidebar.source.control.child.merge.ChildWorktreeMergeBanner.dd754782a1',
            'Merged into parent workspace {{value0}}',
            { value0: parentWorktree.displayName }
          )
        )
        onMerged?.()
        await refreshPreflight()
      } else {
        setMergeError(result.error)
        recordChildWorktreeAutoMergeEvaluation(worktreeId, {
          blockedReasons: result.blockedReasons ?? ['merge-conflict'],
          lastError: result.error
        })
        toast.error(
          result.conflicted
            ? t(
                'auto.components.right.sidebar.source.control.child.merge.ChildWorktreeMergeBanner.3db1966c0e',
                'Merge conflicts must be resolved in the parent workspace'
              )
            : result.error
        )
      }
    })().finally(() => {
      setMerging(false)
    })
  }

  const visibleBlockedReasons: ChildMergeBlockReason[] = [
    ...(preflight?.blockedReasons ?? []),
    ...(evaluation?.blockedReasons ?? []).filter(
      (reason) => !(preflight?.blockedReasons ?? []).includes(reason)
    )
  ]

  return (
    <ChildWorktreeMergeBannerView
      parentName={parentWorktree.displayName}
      parentBranch={parentWorktree.branch ? branchDisplayName(parentWorktree.branch) : null}
      workspaceStatus={childWorktree.workspaceStatus}
      preflight={preflight}
      strategy={strategy}
      merging={merging}
      inspecting={inspecting}
      autoMergeRule={autoMergeRule}
      blockedReasons={visibleBlockedReasons}
      lastError={mergeError ?? evaluation?.lastError ?? null}
      onChangeStrategy={setStrategy}
      onRefreshPreflight={() => void refreshPreflight()}
      onMerge={() => void handleMerge()}
      onUpdateAutoMergeRule={(patch) =>
        setChildWorktreeAutoMergeRule(`repo:${childWorktree.repoId}`, patch)
      }
    />
  )
}
