// Project and session attribution for a dispatched sub-session row.
import type { Repo } from '../../../../../shared/repository/repo-types'
import type { Worktree } from '../../../../../shared/worktree/types'

export function resolveBotDispatchProjectName(
  worktree: Pick<Worktree, 'repoId' | 'path'>,
  repoById: ReadonlyMap<string, Repo>
): string | null {
  const repo = repoById.get(worktree.repoId)
  if (repo?.displayName?.trim()) {
    return repo.displayName.trim()
  }
  const sourcePath = repo?.path || worktree.path
  const parts = sourcePath.split(/[\\/]/).filter(Boolean)
  return parts.at(-1) ?? null
}

type DispatchTab = { contentType?: string; entityId?: string }

export function botDispatchSessionId(
  tabsByWorktree: Readonly<Record<string, readonly DispatchTab[]>> | undefined,
  worktreeId: string
): string | null {
  const tabs = tabsByWorktree?.[worktreeId] ?? []
  return tabs.find((tab) => tab.contentType === 'agent-session')?.entityId ?? null
}
