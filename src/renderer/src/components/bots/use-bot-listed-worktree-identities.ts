import { useAppStoreWithHostStatuses } from '@/store/slices/runtime-status/views/use-runtime-status-view'
import { useMemo } from 'react'
import { useBots, useBotsEnabled } from '@/lib/bot-catalog'
import { useAppStore } from '@/store'
import { selectFolderWorkspaces } from '@/store/workspaces/catalog/workspace-record-fields'
import { selectSidebarChildrenByParentIdentity } from '@/store/slices/worktrees/metadata/cross-store-lineage-parents'
import { useAllWorktrees } from '@/store/slices/worktrees/listing/use-worktree-catalog'
import { getBotHomes, getBotListedWorktreeIdentities } from '../../../../shared/bots/bot-homes'
import type { Worktree } from '../../../../shared/worktree/types'
import { collectIsolatedBotWorktreeIdentities } from '../sidebar/worktree-list/listing/project-sessions-projection'

const NONE: ReadonlySet<string> = new Set()
const NO_CHILDREN: ReadonlyMap<string, readonly Worktree[]> = new Map()

/**
 * Worktrees owned or dispatched by live Bots. Always excluded from Projects so
 * Project+Sessions and Bot+Sessions stay strictly isolated; orphan worktrees whose
 * Bot was deleted are NOT in this set and safely fall back to their project.
 */
export function useBotListedWorktreeIdentities(): ReadonlySet<string> {
  const botsEnabled = useBotsEnabled()
  const bots = useBots(botsEnabled)
  const allWorktrees = useAllWorktrees()
  const folderWorkspaces = useAppStore((s) => selectFolderWorkspaces(s))
  // With no bot to list, Projects skip the sidebar-wide children projection.
  const childrenByParent = useAppStoreWithHostStatuses((s, statuses) =>
    bots.length === 0 ? NO_CHILDREN : selectSidebarChildrenByParentIdentity(s, statuses)
  )
  return useMemo(() => {
    if (bots.length === 0) {
      return NONE
    }
    const homeChildIdentities = getBotListedWorktreeIdentities(
      getBotHomes(bots, folderWorkspaces).map(({ home }) => home),
      childrenByParent
    )
    return collectIsolatedBotWorktreeIdentities(allWorktrees, bots, homeChildIdentities)
  }, [bots, allWorktrees, folderWorkspaces, childrenByParent])
}
