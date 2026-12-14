import { describe, expect, it } from 'vitest'
import type { HostSectionRow } from '../../../../../../shared/sidebar-list/hosts/host-section-rows'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import type { Worktree } from '../../../../../../shared/worktree/types'
import { getWorktreeHostIdentity } from '../../../../../../shared/worktree/host-qualified-identity'
import {
  buildProjectFlatSessionsProjection,
  classifyWorktreeBotOwnership,
  collectIsolatedBotWorktreeIdentities,
  flattenProjectItemRows
} from './project-sessions-projection'

function makeRepo(id: string, displayName: string): Repo {
  return {
    id,
    path: `/workspace/${displayName}`,
    displayName,
    kind: 'git'
  } as Repo
}

function makeWorktree(
  overrides: Partial<Worktree> & { id: string; repoId: string; bot?: string }
): Worktree {
  return {
    path: `/workspace/${overrides.id}`,
    branch: `branch-${overrides.id}`,
    displayName: overrides.id,
    hostId: 'local',
    ...overrides
  } as Worktree
}

describe('project-sessions-projection', () => {
  const liveBots = [
    { id: 'bot-1', name: 'Release Bot', hostId: 'local' as const },
    { id: 'bot-2', name: 'QA Bot', hostId: 'local' as const }
  ]

  it('isolates live Bot worktrees while keeping deleted-Bot orphans as Bot history', () => {
    const regularWt = makeWorktree({ id: 'wt-regular', repoId: 'repo-1' })
    const homeChildWt = makeWorktree({ id: 'wt-home-child', repoId: 'repo-1' })
    const taggedLiveWt = makeWorktree({ id: 'wt-tagged-live', repoId: 'repo-1', bot: 'bot-1' })
    const orphanWt = makeWorktree({ id: 'wt-orphan', repoId: 'repo-1', bot: 'deleted-bot-99' })

    const homeChildren = new Set([getWorktreeHostIdentity(homeChildWt)])

    expect(classifyWorktreeBotOwnership(regularWt, liveBots, homeChildren)).toBe('project')
    expect(classifyWorktreeBotOwnership(homeChildWt, liveBots, homeChildren)).toBe('live-bot')
    expect(classifyWorktreeBotOwnership(taggedLiveWt, liveBots, homeChildren)).toBe('live-bot')
    expect(classifyWorktreeBotOwnership(orphanWt, liveBots, homeChildren)).toBe(
      'orphan-bot-history'
    )

    const isolated = collectIsolatedBotWorktreeIdentities(
      [regularWt, homeChildWt, taggedLiveWt, orphanWt],
      liveBots,
      homeChildren
    )
    expect(isolated.has(getWorktreeHostIdentity(homeChildWt))).toBe(true)
    expect(isolated.has(getWorktreeHostIdentity(taggedLiveWt))).toBe(true)
    expect(isolated.has(getWorktreeHostIdentity(regularWt))).toBe(false)
    expect(isolated.has(getWorktreeHostIdentity(orphanWt))).toBe(false)
  })

  it('flattens sessions across multiple worktrees, excludes empty/bot worktrees, sorts pinned+recent, and paginates top 5', () => {
    const wt1 = makeWorktree({ id: 'wt-1', repoId: 'repo-1' })
    const wtEmpty = makeWorktree({ id: 'wt-empty', repoId: 'repo-1' })
    const wtBot = makeWorktree({ id: 'wt-bot', repoId: 'repo-1', bot: 'bot-1' })
    const wtPinned = makeWorktree({ id: 'wt-pinned', repoId: 'repo-1', isPinned: true })
    const wtOrphan = makeWorktree({ id: 'wt-orphan', repoId: 'repo-1', bot: 'removed-bot' })

    const sessionsByWt: Record<string, { paneKey: string; session: string; activityAt: number }[]> =
      {
        'wt-1': [
          { paneKey: 's1', session: 'S1', activityAt: 100 },
          { paneKey: 's2', session: 'S2', activityAt: 500 },
          { paneKey: 's3', session: 'S3', activityAt: 300 },
          { paneKey: 's4', session: 'S4', activityAt: 200 }
        ],
        'wt-empty': [],
        'wt-bot': [{ paneKey: 's-bot', session: 'Bot Task', activityAt: 999 }],
        'wt-pinned': [{ paneKey: 's-pin', session: 'Pinned Task', activityAt: 50 }],
        'wt-orphan': [{ paneKey: 's-orphan', session: 'Orphan Task', activityAt: 400 }]
      }

    const collapsed = buildProjectFlatSessionsProjection({
      worktrees: [wt1, wtEmpty, wtBot, wtPinned, wtOrphan],
      liveBots,
      botHomeChildIdentities: new Set(),
      getSessionsForWorktree: (w) => sessionsByWt[w.id] ?? [],
      expanded: false
    })

    // Bot session is excluded; total visible non-Bot sessions = 6 (pinned + 4 regular + 1 orphan).
    expect(collapsed.totalCount).toBe(6)
    expect(collapsed.visibleSessions).toHaveLength(5)
    expect(collapsed.hiddenCount).toBe(1)
    expect(collapsed.hasMore).toBe(true)
    expect(collapsed.visibleSessions.map((s) => s.paneKey)).toEqual([
      's-pin',
      's2',
      's-orphan',
      's3',
      's4'
    ])
    expect(collapsed.visibleSessions.find((s) => s.paneKey === 's-orphan')?.isBotHistory).toBe(true)
    expect(collapsed.visibleSessions.find((s) => s.paneKey === 's2')?.isBotHistory).toBe(false)

    const expanded = buildProjectFlatSessionsProjection({
      worktrees: [wt1, wtEmpty, wtBot, wtPinned, wtOrphan],
      liveBots,
      botHomeChildIdentities: new Set(),
      getSessionsForWorktree: (w) => sessionsByWt[w.id] ?? [],
      expanded: true
    })
    expect(expanded.visibleSessions).toHaveLength(6)
    expect(expanded.hiddenCount).toBe(0)
    expect(expanded.hasMore).toBe(false)
  })

  it('collapses multiple worktree item rows under a project into one continuous project-sessions row (zero blank-gap wrappers)', () => {
    const repo = makeRepo('repo-1', 'Tavro')
    const wt1 = makeWorktree({ id: 'wt-1', repoId: 'repo-1' })
    const wt2 = makeWorktree({ id: 'wt-2', repoId: 'repo-1' })
    const wt3 = makeWorktree({ id: 'wt-3', repoId: 'repo-1' })

    const rows = [
      { type: 'header', key: 'repo:repo-1', label: 'Tavro', count: 3 } as HostSectionRow,
      {
        type: 'item',
        rowKey: 'repo:repo-1::wt-1',
        sectionKey: 'repo:repo-1',
        repo,
        worktree: wt1,
        depth: 0,
        groupDepth: 0
      } as HostSectionRow,
      {
        type: 'item',
        rowKey: 'repo:repo-1::wt-2',
        sectionKey: 'repo:repo-1',
        repo,
        worktree: wt2,
        depth: 0,
        groupDepth: 0
      } as HostSectionRow,
      {
        type: 'item',
        rowKey: 'repo:repo-1::wt-3',
        sectionKey: 'repo:repo-1',
        repo,
        worktree: wt3,
        depth: 0,
        groupDepth: 0
      } as HostSectionRow
    ]

    const flattened = flattenProjectItemRows({ rows, enabled: true })
    expect(flattened).toHaveLength(2)
    expect(flattened[0]?.type).toBe('header')
    expect(flattened[1]?.type).toBe('project-sessions')
    if (flattened[1]?.type === 'project-sessions') {
      expect(flattened[1].worktrees.map((w) => w.id)).toEqual(['wt-1', 'wt-2', 'wt-3'])
    }
  })
})
