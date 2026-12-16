import { describe, expect, it } from 'vitest'
import {
  buildSidebarFeedRows,
  type SidebarFeedView
} from '../../../../../../shared/sidebar-list/feed/sidebar-feed-rows'
import type { SidebarFeedDomains } from '../../../../../../shared/sidebar-list/feed/sidebar-feed-domains'
import type { WorkspaceRow } from '../../../../../../shared/sidebar-list/feed-facts/workspace-rows'
import { buildSidebarFeedCatalog } from '../../../../../../shared/sidebar-list/catalog/sidebar-feed-catalog'
import { NO_WORKSPACE_ROW_FILTERS } from '../../../../../../shared/workspace-view/workspace-row-filters'
import { composeWorktreeHostIdentity } from '../../../../../../shared/worktree/host-qualified-identity'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import { collectBotOwnedWorktreeIdentities } from './project-sessions-projection'
import {
  countUnreadBySectionKey,
  filterSectionRowsForActivityFocus
} from './sidebar-activity-focus-filter'

const BOT_HOME_KEY = 'folder:fw-bot'

function makeRepo(id: string): Repo {
  return {
    id,
    path: `/workspace/${id}`,
    displayName: id,
    badgeColor: '#737373',
    addedAt: 1,
    kind: 'git'
  } as Repo
}

function makeRow(overrides: Partial<WorkspaceRow> & { id: string }): WorkspaceRow {
  return {
    hostId: 'local',
    kind: 'git',
    repoId: 'repo-a',
    path: `/workspace/${overrides.id}`,
    branch: `branch-${overrides.id}`,
    displayName: overrides.id,
    isMainWorktree: false,
    lineage: null,
    isPinned: false,
    isArchived: false,
    isUnread: false,
    workspaceStatus: 'in-progress',
    comment: '',
    sortOrder: 0,
    createdAt: 100,
    recentAt: 100,
    linkedIssue: null,
    linkedPR: null,
    linkedLinearIssue: null,
    linkedGitLabMR: null,
    linkedGitLabIssue: null,
    linkedItems: [],
    defaultBranch: false,
    ...overrides
  } as WorkspaceRow
}

function handedOverRow(id: string, repoId: string): WorkspaceRow {
  return makeRow({
    id,
    repoId,
    workspaceLineage: {
      parentWorkspaceKey: BOT_HOME_KEY,
      parentInstanceId: 'fw-bot',
      childInstanceId: null
    }
  })
}

const botHomeRow = makeRow({
  id: BOT_HOME_KEY,
  kind: 'folder',
  repoId: 'folder-workspace:bots',
  displayName: 'Release Bot',
  path: '/bots/release'
})

function makeDomains(rows: readonly WorkspaceRow[]): SidebarFeedDomains {
  const workspaces = new Map(
    rows.map((row) => [composeWorktreeHostIdentity('local', row.id), row] as const)
  )
  return {
    workspaces,
    activity: new Map(),
    review: new Map(),
    creations: new Map(),
    pairedServerHosts: new Map(),
    pairedServerRows: new Map(),
    repoIcons: new Map(),
    desktop: null,
    projectCatalog: null,
    retention: null
  }
}

const view: SidebarFeedView = {
  groupBy: 'repo',
  sortBy: 'recent',
  projectOrderBy: 'manual',
  collapsedGroups: new Set(),
  filters: { ...NO_WORKSPACE_ROW_FILTERS },
  workspaceHostScope: 'all',
  visibleWorkspaceHostIds: null,
  workspaceStatuses: [],
  pinnedDisplayPolicy: 'single-location',
  defaultHostId: 'local',
  hostLabelOverrides: new Map(),
  localHostLabel: 'This Mac',
  workspaceHostOrder: []
}

describe('handover to bot project visibility', () => {
  it('keeps single- and multi-workspace projects in Projects after handing a workspace to a bot', () => {
    const repos = [makeRepo('repo-a'), makeRepo('repo-b')]
    const singleProjectRow = handedOverRow('wt-a1', 'repo-a')
    const multiHandedRow = handedOverRow('wt-b1', 'repo-b')
    const multiNormalRow = makeRow({ id: 'wt-b2', repoId: 'repo-b' })
    const domains = makeDomains([botHomeRow, singleProjectRow, multiHandedRow, multiNormalRow])

    const built = buildSidebarFeedRows(domains, buildSidebarFeedCatalog(null, repos, []), view)

    expect(built.visibleWorktrees.map((worktree) => worktree.id).sort()).toEqual([
      'wt-a1',
      'wt-b1',
      'wt-b2'
    ])
    const headers = built.sectionRows.filter((row) => row.type === 'header')
    const items = built.sectionRows.filter((row) => row.type === 'item')
    expect(headers.map((row) => row.key)).toEqual(
      expect.arrayContaining(['repo:repo-a', 'repo:repo-b'])
    )
    expect(items.map((row) => row.worktree.id).sort()).toEqual(['wt-a1', 'wt-b1', 'wt-b2'])

    // The bot side still owns the handed-over line for dispatch and hints.
    const identity = composeWorktreeHostIdentity('local', 'wt-a1')
    const owned = collectBotOwnedWorktreeIdentities(
      [{ id: 'wt-a1', hostId: 'local' }],
      [{ id: 'bot-1', name: 'Release Bot', hostId: 'local' }],
      new Set([identity])
    )
    expect(owned.has(identity)).toBe(true)
  })

  it('keeps handed-over rows in unread filtering and counts for the project', () => {
    const repos = [makeRepo('repo-a')]
    const row = handedOverRow('wt-a1', 'repo-a')
    const unreadRow = makeRow({ ...row, isUnread: true })
    const domains = makeDomains([botHomeRow, unreadRow])
    const built = buildSidebarFeedRows(domains, buildSidebarFeedCatalog(null, repos, []), view)
    const unreadIds = new Set(
      built.visibleWorktrees.filter((worktree) => worktree.isUnread).map((worktree) => worktree.id)
    )
    const filtered = filterSectionRowsForActivityFocus(built.sectionRows, unreadIds)
    expect(filtered.some((item) => item.type === 'item' && item.worktree.id === 'wt-a1')).toBe(true)
    expect(countUnreadBySectionKey(built.sectionRows, unreadIds).get('repo:repo-a')).toBe(1)
  })
})
