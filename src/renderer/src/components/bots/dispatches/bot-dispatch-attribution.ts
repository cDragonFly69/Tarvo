// Project and session attribution for a dispatched sub-session row.
import type { Repo } from '../../../../../shared/repository/repo-types'
import type { Worktree } from '../../../../../shared/worktree/types'
import type { BotItem } from '../../../../../shared/bots/bot-items'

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

export function findBotDispatchItemUid(
  worktree: Pick<Worktree, 'displayName' | 'branch'>,
  items: readonly BotItem[]
): string | null {
  const candidates = new Set(
    [worktree.displayName?.trim(), worktree.branch?.trim()]
      .filter((value): value is string => Boolean(value))
      .map((value) => value.toLowerCase())
  )
  for (const item of items) {
    if (candidates.has(item.title.trim().toLowerCase())) {
      return item.uid
    }
    for (const link of item.links) {
      if (
        link.kind === 'dispatch' &&
        link.title &&
        candidates.has(link.title.trim().toLowerCase())
      ) {
        return item.uid
      }
    }
  }
  return null
}
