import type { Store } from '../../persistence/loading-store/store'
import type { Repo } from '../../../shared/repository/repo-types'
import { getRepoMainWorktreeId } from '../../../shared/worktree/id'
import {
  hostWorktreeTargetForRepo,
  readWorktreeMetaForRepo
} from '../../persistence/host-qualified-worktree-meta'

type ProjectReopenStore = Pick<Store, 'updateRepo' | 'setWorktreeMeta'> &
  Partial<Pick<Store, 'getWorktreeMetaForHost'>>

/** Re-adding an existing project lifts its hide and metadata-only archive for that host. */
export function restoreProjectOnReopen(
  store: ProjectReopenStore,
  repo: Repo
): { repo: Repo; alreadyExisted: boolean } | { error: string } {
  const hidden = repo.hiddenAt !== undefined
  const visible = hidden ? store.updateRepo(repo, { hiddenAt: undefined }) : repo
  if (!visible) {
    return { error: 'The project was removed while it was being opened. Try again.' }
  }
  const id = getRepoMainWorktreeId(visible)
  const meta = readWorktreeMetaForRepo(store, id, visible)
  // A removed checkout needs its branch restored separately. Only lift a metadata-only archive.
  const archived = meta?.isArchived && !meta.archivedCheckout
  if (archived) {
    store.setWorktreeMeta(hostWorktreeTargetForRepo(id, visible), { isArchived: false })
  }
  return { repo: visible, alreadyExisted: !hidden && !archived }
}
