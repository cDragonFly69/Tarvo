import type { AppState } from '@/store/types'
import { resolveVisibleWorkspaceHostIds } from '../../../../../../shared/workspace-view/workspace-host-visibility'
import type { ExecutionHostId } from '../../../../../../shared/execution-host/execution-host'

export type ProjectFilterRevealState = {
  filterRepoIds: readonly string[]
  setFilterRepoIds: (repoIds: readonly string[]) => void
}

type HostFilterRevealState = Pick<
  AppState,
  'visibleWorkspaceHostIds' | 'workspaceHostScope' | 'setVisibleWorkspaceHostIds'
>

export function revealHostInWorkspaceFilter(
  state: HostFilterRevealState,
  hostId: ExecutionHostId
): void {
  const shown = resolveVisibleWorkspaceHostIds(
    state.visibleWorkspaceHostIds,
    state.workspaceHostScope
  )
  if (shown && !shown.includes(hostId)) {
    state.setVisibleWorkspaceHostIds([...shown, hostId])
  }
}

/** A project with no loaded workspace still needs its placeholder to pass both filters. */
export function revealAddedProject(
  state: ProjectFilterRevealState & HostFilterRevealState,
  repoId: string,
  hostId: ExecutionHostId
): void {
  revealRepoInProjectFilter(state, repoId)
  revealHostInWorkspaceFilter(state, hostId)
}

export function revealRepoInProjectFilter(state: ProjectFilterRevealState, repoId: string): void {
  // Why: an empty allow-list disables filtering, so adding one id would narrow the unfiltered view.
  if (state.filterRepoIds.length === 0 || state.filterRepoIds.includes(repoId)) {
    return
  }
  state.setFilterRepoIds([...state.filterRepoIds, repoId])
}
