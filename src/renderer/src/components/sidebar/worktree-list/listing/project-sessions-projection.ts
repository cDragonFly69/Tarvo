import type { Bot } from '../../../../../../shared/bot-types'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import type { HostSectionRow } from '../../../../../../shared/sidebar-list/hosts/host-section-rows'
import { PINNED_GROUP_KEY } from '../../../../../../shared/sidebar-list/sections/group-keys'
import { getWorktreeHostIdentity } from '../../../../../../shared/worktree/host-qualified-identity'
import type { Worktree } from '../../../../../../shared/worktree/types'

export const DEFAULT_PROJECT_SESSIONS_LIMIT = 5

export type LiveBotIdentityRef = Pick<Bot, 'id' | 'name' | 'hostId'>

export type WorktreeBotOwnership = 'live-bot' | 'orphan-bot-history' | 'project'

export type WorktreeBotRef = Pick<Worktree, 'id' | 'hostId'> & { bot?: string }

/**
 * Classifies a worktree's ownership between live Bots, deleted-Bot orphan history, and regular projects.
 * - Live Bot ownership: either sits under a live Bot's home lineage OR `worktree.bot` matches a live Bot.
 * - Orphan Bot history: `worktree.bot` is set, but no live Bot matches it (bot was deleted -> safe fallback to project with badge).
 * - Regular project: neither.
 */
export function classifyWorktreeBotOwnership(
  worktree: WorktreeBotRef,
  liveBots: readonly LiveBotIdentityRef[],
  botHomeChildIdentities: ReadonlySet<string>
): WorktreeBotOwnership {
  const hostIdentity = getWorktreeHostIdentity(worktree)
  if (botHomeChildIdentities.has(hostIdentity)) {
    return 'live-bot'
  }
  const botTag = worktree.bot?.trim()
  if (!botTag) {
    return 'project'
  }
  const matchesLiveBot = liveBots.some(
    (bot) => bot.id === botTag || bot.name.trim().toLowerCase() === botTag.toLowerCase()
  )
  return matchesLiveBot ? 'live-bot' : 'orphan-bot-history'
}

/**
 * Collects every worktree host identity that belongs to a currently live Bot and must be
 * strictly isolated out of the Projects sidebar list.
 */
export function collectIsolatedBotWorktreeIdentities(
  worktrees: readonly WorktreeBotRef[],
  liveBots: readonly LiveBotIdentityRef[],
  botHomeChildIdentities: ReadonlySet<string>
): ReadonlySet<string> {
  if (liveBots.length === 0 && botHomeChildIdentities.size === 0) {
    return botHomeChildIdentities
  }
  const isolated = new Set<string>(botHomeChildIdentities)
  for (const worktree of worktrees) {
    if (classifyWorktreeBotOwnership(worktree, liveBots, botHomeChildIdentities) === 'live-bot') {
      isolated.add(getWorktreeHostIdentity(worktree))
    }
  }
  return isolated
}

export type ProjectFlatSessionInput<TSession = unknown> = {
  paneKey: string
  worktree: Worktree
  session: TSession
  isPinned: boolean
  activityAt: number
  isBotHistory: boolean
}

export type ProjectFlatSessionsProjection<TSession = unknown> = {
  allSessions: readonly ProjectFlatSessionInput<TSession>[]
  visibleSessions: readonly ProjectFlatSessionInput<TSession>[]
  totalCount: number
  hiddenCount: number
  hasMore: boolean
}

/**
 * Flattens all visible non-Bot sessions across every worktree of a project into a single
 * continuous sorted array (pinned first, then newest activity first), with zero empty
 * worktree shells or per-worktree group containers.
 */
export function buildProjectFlatSessionsProjection<TSession>(args: {
  worktrees: readonly Worktree[]
  liveBots: readonly LiveBotIdentityRef[]
  botHomeChildIdentities: ReadonlySet<string>
  getSessionsForWorktree: (
    worktree: Worktree
  ) => readonly { paneKey: string; session: TSession; activityAt: number; isPinned?: boolean }[]
  expanded: boolean
  limit?: number
}): ProjectFlatSessionsProjection<TSession> {
  const {
    worktrees,
    liveBots,
    botHomeChildIdentities,
    getSessionsForWorktree,
    expanded,
    limit = DEFAULT_PROJECT_SESSIONS_LIMIT
  } = args

  const flattened: ProjectFlatSessionInput<TSession>[] = []
  const seenPaneKeys = new Set<string>()

  for (const worktree of worktrees) {
    const ownership = classifyWorktreeBotOwnership(worktree, liveBots, botHomeChildIdentities)
    if (ownership === 'live-bot') {
      continue
    }
    const sessions = getSessionsForWorktree(worktree)
    for (const item of sessions) {
      if (seenPaneKeys.has(item.paneKey)) {
        continue
      }
      seenPaneKeys.add(item.paneKey)
      flattened.push({
        paneKey: item.paneKey,
        worktree,
        session: item.session,
        isPinned: Boolean(item.isPinned || worktree.isPinned),
        activityAt: item.activityAt,
        isBotHistory: ownership === 'orphan-bot-history'
      })
    }
  }

  flattened.sort((a, b) => {
    if (a.isPinned !== b.isPinned) {
      return a.isPinned ? -1 : 1
    }
    if (b.activityAt !== a.activityAt) {
      return b.activityAt - a.activityAt
    }
    return a.paneKey.localeCompare(b.paneKey)
  })

  const totalCount = flattened.length
  const visibleSessions = expanded ? flattened : flattened.slice(0, limit)
  const hiddenCount = Math.max(0, totalCount - visibleSessions.length)

  return {
    allSessions: flattened,
    visibleSessions,
    totalCount,
    hiddenCount,
    hasMore: hiddenCount > 0
  }
}

export type ProjectSessionsRow = {
  type: 'project-sessions'
  key: string
  sectionKey: string
  repo: Repo
  worktrees: readonly Worktree[]
  groupDepth: number
}

export type FlattenedSidebarRow = HostSectionRow | ProjectSessionsRow

/**
 * Collapses per-worktree item rows under each project (`groupBy === 'repo'`) into a single
 * continuous `project-sessions` row so empty/hidden worktree shells can never produce blank
 * gaps or stacked per-worktree margins between adjacent sessions.
 */
export function flattenProjectItemRows(args: {
  rows: readonly HostSectionRow[]
  enabled: boolean
}): FlattenedSidebarRow[] {
  const { rows, enabled } = args
  if (!enabled) {
    return [...rows]
  }

  const result: FlattenedSidebarRow[] = []
  let index = 0

  while (index < rows.length) {
    const row = rows[index]!
    if (row.type !== 'item' || row.sectionKey === PINNED_GROUP_KEY || !row.repo) {
      result.push(row)
      index += 1
      continue
    }

    // Collect contiguous item rows belonging to the same project section.
    const sectionKey = row.sectionKey
    const repo = row.repo
    const groupDepth = row.groupDepth
    const worktrees: Worktree[] = []
    let cursor = index
    while (cursor < rows.length) {
      const candidate = rows[cursor]!
      if (candidate.type !== 'item' || candidate.sectionKey !== sectionKey) {
        break
      }
      worktrees.push(candidate.worktree)
      cursor += 1
    }

    result.push({
      type: 'project-sessions',
      key: `project-sessions:${sectionKey}`,
      sectionKey,
      repo,
      worktrees,
      groupDepth
    })
    index = cursor
  }

  return result
}
