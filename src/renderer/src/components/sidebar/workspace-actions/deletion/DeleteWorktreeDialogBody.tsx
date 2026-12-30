import type { ExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import type { Worktree } from '../../../../../../shared/worktree/types'
import type { useAppStore } from '@/store'
import { getWorktreeHostIdentity } from '../../../../../../shared/worktree/host-qualified-identity'
import { DeleteWorktreeChangesSummary } from './DeleteWorktreeChangesSummary'
import { DeleteWorktreeError } from './DeleteWorktreeError'
import { DeleteWorktreeLineageReview } from './DeleteWorktreeLineageReview'
import { DeleteWorktreeTargetPreview } from './DeleteWorktreeTargetPreview'
import type { getWorkspaceDeleteLineage } from './workspace-delete-lineage'
import type { useDeleteWorktreeDirtyChanges } from './use-delete-worktree-dirty-changes'
import type { useDeleteWorktreeAtRiskLocalFiles } from './use-delete-worktree-at-risk-local-files'
import type { useRemovalUnsavedFiles } from './use-removal-unsaved-files'

export function DeleteWorktreeDialogBody({
  isMainWorktree,
  hasLineageReview,
  isBatchDelete,
  worktree,
  worktrees,
  allWorktrees,
  lineage,
  repoMap,
  hostLabelById,
  deleteStateByWorktreeId,
  dirtyChanges,
  atRiskLocalFilesByIdentity,
  unsavedFiles,
  preserveChildrenSelected,
  canPreserveChildren,
  errorMessage,
  canForceDeleteError
}: {
  isMainWorktree: boolean
  hasLineageReview: boolean
  isBatchDelete: boolean
  worktree: Worktree | null
  worktrees: readonly Worktree[]
  allWorktrees: readonly Worktree[]
  lineage: ReturnType<typeof getWorkspaceDeleteLineage>
  repoMap: Map<string, Repo>
  hostLabelById: ReadonlyMap<ExecutionHostId, string>
  deleteStateByWorktreeId: ReturnType<typeof useAppStore.getState>['deleteStateByWorktreeId']
  dirtyChanges: ReturnType<typeof useDeleteWorktreeDirtyChanges>
  atRiskLocalFilesByIdentity: ReturnType<typeof useDeleteWorktreeAtRiskLocalFiles>
  unsavedFiles: ReturnType<typeof useRemovalUnsavedFiles>
  preserveChildrenSelected: boolean
  canPreserveChildren: boolean
  errorMessage: string | null
  canForceDeleteError: boolean
}): React.JSX.Element | null {
  const error = errorMessage ? (
    <DeleteWorktreeError message={errorMessage} canForceDelete={canForceDeleteError} />
  ) : null

  const body = isMainWorktree ? null : hasLineageReview && worktree ? (
    <DeleteWorktreeLineageReview
      key={getWorktreeHostIdentity(worktree)}
      parent={worktree}
      descendants={lineage.descendants}
      repoMap={repoMap}
      dirtyChanges={dirtyChanges}
      atRiskLocalFilesByIdentity={atRiskLocalFilesByIdentity}
      unsavedFiles={unsavedFiles}
      keepChildren={preserveChildrenSelected && canPreserveChildren}
    />
  ) : isBatchDelete ? (
    <div className="scrollbar-sleek flex h-48 max-h-[50vh] min-w-0 flex-col gap-3 overflow-y-auto *:shrink-0">
      <DeleteWorktreeTargetPreview
        isBatchDelete
        unsavedFileCount={unsavedFiles.length}
        worktree={worktree}
        worktrees={worktrees}
        collisionWorktrees={allWorktrees}
        hostLabelById={hostLabelById}
        deleteStateByWorktreeId={deleteStateByWorktreeId}
        changeCheckStatesByWorktreeId={dirtyChanges.checkStates}
        dirtyChangeCountsByWorktreeId={dirtyChanges.counts}
        dirtyChangePreviewsByWorktreeId={dirtyChanges.previews}
        atRiskLocalFilesByIdentity={atRiskLocalFilesByIdentity}
      />
    </div>
  ) : worktree ? (
    <DeleteWorktreeChangesSummary
      worktree={worktree}
      dirtyChanges={dirtyChanges}
      unsavedFiles={unsavedFiles}
      atRiskLocalFilesByIdentity={atRiskLocalFilesByIdentity}
    />
  ) : null

  return (
    <>
      {body}
      {hasLineageReview && error ? (
        <div className="scrollbar-sleek max-h-1/4 shrink-0 space-y-2 overflow-y-auto">{error}</div>
      ) : (
        error
      )}
    </>
  )
}
