import { describe, expect, it } from 'vitest'
import { DEFAULT_BOT_SIDEBAR_VIEW } from '../../../src/shared/bots/bot-sidebar-view'
import type { BotGroup } from '../../../src/shared/bots/bot-group'
import type { Worktree } from '../worktree/workspace-list/workspace-list-types'
import type { ListedBot } from './host-bots-operations'
import {
  buildHostBotSections,
  isProjectListRow,
  projectListRows,
  type HostBotListing
} from './host-bot-sections'
import type { HostBotSectionInputs } from './host-bot-entries'

const BOT_REPO = 'folder-workspace:bots-group'
const REPO_HOSTS = new Map<string, never>()

function row(worktreeId: string, overrides: Partial<Worktree> = {}): Worktree {
  return {
    worktreeId,
    hostId: 'local',
    repoId: 'repo-a',
    repo: 'repo-a',
    branch: 'main',
    displayName: worktreeId,
    path: `/work/${worktreeId}`,
    liveTerminalCount: 0,
    hasAttachedPty: false,
    unread: false,
    isPinned: false,
    linkedPR: null,
    ...overrides
  } as Worktree
}

const botHome = row('folder:fw-bot', {
  workspaceKind: 'folder-workspace',
  repoId: BOT_REPO,
  botHome: true
})
const groupHome = row('folder:fw-group', {
  workspaceKind: 'folder-workspace',
  repoId: BOT_REPO
})
const handedOver = row('wt-handover', {
  workspaceLineage: { parentWorkspaceKey: 'folder:fw-bot', childInstanceId: null }
})
const projectFolder = row('folder:fw-project', {
  workspaceKind: 'folder-workspace',
  repoId: 'folder-workspace:project-group'
})

function inputs(
  listings: readonly HostBotListing[],
  rows: readonly Worktree[]
): HostBotSectionInputs {
  return {
    rows,
    listings,
    collapsedGroups: new Set(),
    repoHostIdByRepoId: REPO_HOSTS,
    search: '',
    drawRow: (worktree) => ({ row: worktree, view: {} }),
    pairedHostId: 'paired-host',
    chatTrees: new Map(),
    chatFolds: {},
    chatSteps: {}
  }
}

const bot: ListedBot = {
  id: 'bot-1',
  name: 'Release Bot',
  folderWorkspaceId: 'fw-bot',
  avatar: null,
  paused: false,
  chatSessionId: null
}

const group = {
  id: 'group-1',
  name: 'Room',
  hostId: 'local',
  revision: 1,
  folder: 'group-room',
  folderWorkspaceId: 'fw-group',
  createdAt: 1,
  members: [],
  replyMode: { kind: 'bot', botId: 'bot-1' }
} as unknown as BotGroup

const rows = [botHome, groupHome, handedOver, projectFolder]

describe('host bot home filtering', () => {
  it('excludes Bot Home and Group Home rows from Projects when bots are off', () => {
    const listing: HostBotListing = {
      kind: 'listed',
      hostId: 'local',
      hostLabel: 'This Mac',
      bots: [bot],
      hideBotCreated: true,
      view: DEFAULT_BOT_SIDEBAR_VIEW,
      workspaceLineage: {},
      worktreeLineage: {},
      createRefusal: 'bots-off',
      groups: [group]
    }
    const sections = buildHostBotSections(inputs([listing], rows))
    expect(sections.homeIdentities).toEqual(
      new Set(['local|folder:fw-bot', 'local|folder:fw-group'])
    )
    expect(
      projectListRows(rows, sections.homeIdentities, REPO_HOSTS).map((entry) => entry.worktreeId)
    ).toEqual(['wt-handover', 'folder:fw-project'])
  })

  it('keeps listed-host bot homes filtered while keeping handed-over workspaces visible', () => {
    const listing: HostBotListing = {
      kind: 'listed',
      hostId: 'local',
      hostLabel: 'This Mac',
      bots: [bot],
      hideBotCreated: true,
      view: DEFAULT_BOT_SIDEBAR_VIEW,
      workspaceLineage: {},
      worktreeLineage: {},
      groups: [group]
    }
    const sections = buildHostBotSections(inputs([listing], rows))
    expect(sections.homeIdentities).toEqual(
      new Set(['local|folder:fw-bot', 'local|folder:fw-group'])
    )
    const listed = projectListRows(rows, sections.homeIdentities, REPO_HOSTS).map(
      (entry) => entry.worktreeId
    )
    expect(listed).toEqual(['wt-handover', 'folder:fw-project'])
  })

  it('keeps handed-over project rows while hiding homes on an unreachable host', () => {
    const listing: HostBotListing = {
      kind: 'unreachable',
      hostId: 'local',
      hostLabel: 'This Mac'
    }
    const sections = buildHostBotSections(inputs([listing], rows))
    expect(sections.homeIdentities).toEqual(
      new Set(['local|folder:fw-bot', 'local|folder:fw-group'])
    )
    expect(isProjectListRow(handedOver, sections.homeIdentities, REPO_HOSTS)).toBe(true)
    expect(isProjectListRow(projectFolder, sections.homeIdentities, REPO_HOSTS)).toBe(true)
    expect(isProjectListRow(botHome, sections.homeIdentities, REPO_HOSTS)).toBe(false)
    expect(isProjectListRow(groupHome, sections.homeIdentities, REPO_HOSTS)).toBe(false)
  })
})
