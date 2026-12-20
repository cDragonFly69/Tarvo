import { useMemo } from 'react'
import { useBots, useBotsEnabled } from '@/lib/bot-catalog'
import { BotAvatar } from '@/components/bots/BotAvatar'
import {
  resolveWorktreeOwner,
  selectFolderAncestorsByIdentity
} from '@/components/bots/use-worktree-bot'
import { useAppStoreWithHostStatuses } from '@/store/slices/runtime-status/views/use-runtime-status-view'
import { getWorktreeHostIdentity } from '../../../../../../shared/worktree/host-qualified-identity'
import type { ProjectSessionsRow } from '../listing/project-sessions-projection'

export function useProjectSessionOwner(row?: ProjectSessionsRow) {
  const enabled = useBotsEnabled()
  const bots = useBots(enabled && !!row)
  const folders = useAppStoreWithHostStatuses((state, statuses) =>
    row && bots.length > 0 ? selectFolderAncestorsByIdentity(state, statuses) : null
  )
  return useMemo(() => {
    if (!row || !folders) {
      return null
    }
    let owner: ReturnType<typeof resolveWorktreeOwner> = null
    for (const worktree of row.worktrees) {
      const ancestors = folders.get(getWorktreeHostIdentity(worktree))
      const bot = resolveWorktreeOwner(worktree, ancestors, bots)
      if (!bot || (owner && owner !== bot)) {
        return null
      }
      owner = bot
    }
    return owner
  }, [row, folders, bots])
}

export function ProjectSessionOwner({ row }: { row: ProjectSessionsRow }) {
  const owner = useProjectSessionOwner(row)
  if (!owner) {
    return null
  }
  return (
    <span
      title={owner.name}
      className="ml-auto inline-flex min-w-0 max-w-[42%] items-center gap-1.5 text-2xs text-muted-foreground group-hover/project-header:hidden"
    >
      <BotAvatar bot={owner} className="size-4 shrink-0 rounded-sm border-0" />
      <span className="truncate">{owner.name}</span>
    </span>
  )
}
