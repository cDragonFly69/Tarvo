import { describe, expect, it } from 'vitest'
import { DEFAULT_BOT_SIDEBAR_VIEW } from '../../../src/shared/bots/bot-sidebar-view'
import type { Worktree as HostWorktree } from '../../../src/shared/worktree/types'
import { composeWorktreeHostIdentity } from '../../../src/shared/worktree/host-qualified-identity'
import { getWorktreeRowIdentity } from '../worktree/row-presentation/worktree-host-row-identity'
import type { Worktree, WorkspaceListItem } from '../worktree/workspace-list/workspace-list-types'
import { hostBotWorkerLines, type HostBotLineage } from './host-bot-worker-lines'

const HOME_ID = 'folder:fw-bot-1'
const HOME_IDENTITY = composeWorktreeHostIdentity('local', HOME_ID)

function mobileRow(worktreeId: string, displayName = worktreeId): Worktree {
  return {
    worktreeId,
    hostId: 'local',
    repoId: 'repo-a',
    repo: 'repo-a',
    branch: 'main',
    displayName,
    path: `/work/${worktreeId}`,
    liveTerminalCount: 0,
    hasAttachedPty: false,
    unread: false,
    isPinned: false,
    linkedPR: null
  }
}

function hostWorktree(id: string): HostWorktree {
  return {
    id,
    hostId: 'local',
    repoId: 'repo-a',
    path: `/work/${id}`,
    branch: 'main',
    head: '',
    isBare: false,
    displayName: id,
    comment: '',
    linkedIssue: null,
    linkedPR: null,
    linkedLinearIssue: null,
    isMainWorktree: false,
    isArchived: false,
    isPinned: false,
    isUnread: false,
    sortOrder: 0,
    lastActivityAt: 1
  } as HostWorktree
}

function drawLine(row: Worktree): WorkspaceListItem {
  return { row, view: {} }
}

describe('hostBotWorkerLines sectionListKey', () => {
  it('gives every bot worker line its own sectionListKey away from its project row key', () => {
    const worker = mobileRow('wt-worker', 'Handed over worker')
    const child = mobileRow('wt-child', 'Worker child')
    const lineage: HostBotLineage = {
      childrenByParentIdentity: new Map([
        [HOME_IDENTITY, [hostWorktree(worker.worktreeId)]],
        [composeWorktreeHostIdentity('local', worker.worktreeId), [hostWorktree(child.worktreeId)]]
      ]),
      rowByIdentity: new Map(
        [worker, child].map((row) => [getWorktreeRowIdentity(row), row] as const)
      ),
      hostOf: () => 'local'
    }
    const result = hostBotWorkerLines({
      listing: { view: DEFAULT_BOT_SIDEBAR_VIEW },
      homeRow: mobileRow(HOME_ID, 'Release Bot'),
      lineage,
      drawRow: drawLine,
      paused: false
    })

    const keys = result.lines.map((line) => line.view.sectionListKey)
    expect(keys).toEqual([
      `bot-worker:${HOME_IDENTITY}:${composeWorktreeHostIdentity('local', worker.worktreeId)}`,
      `bot-worker:${HOME_IDENTITY}:${composeWorktreeHostIdentity('local', child.worktreeId)}`
    ])
    expect(new Set(keys).size).toBe(keys.length)
    for (const line of result.lines) {
      expect(line.view.sectionListKey).not.toBe(getWorktreeRowIdentity(line.row))
    }
  })
})
