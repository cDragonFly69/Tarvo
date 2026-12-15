import { describe, expect, it } from 'vitest'
import {
  classifyDispatchBucket,
  workerBucket,
  groupBotDispatches,
  filterDispatches,
  type BotDispatchEntry
} from './bot-dispatches-model'

import { recordedWorkerRow } from '../../../../../shared/bots/bot-activity-recorded-workers'

describe('Bot dispatches', () => {
  it('uses live dispatches without worktrees, prioritizes approvals, and ignores stale statuses after settlement', () => {
    const record = {
      dispatchId: 'a',
      taskId: 't',
      runId: 'r',
      title: 'Migration',
      state: 'working',
      agent: 'codex',
      liveness: 'live',
      host: 'local',
      worktreeId: null,
      paneKey: null,
      chatSessionId: 's',
      startedAt: 1,
      settledAt: null
    } as const
    const row = recordedWorkerRow(record, { kind: 'chat' }, null)
    expect(workerBucket('idle', row, false)).toBe('running')
    expect(workerBucket('idle', row, true)).toBe('needs-you')
    expect(workerBucket('working', { ...row, dot: 'permission' }, false)).toBe('needs-you')
    expect(
      workerBucket(
        'permission',
        { ...row, worker: { ...record, state: 'completed', settledAt: 2 } },
        true
      )
    ).toBe('completed')
  })

  it('groups dispatched sub-sessions into running, needs-you, and completed buckets', () => {
    expect(classifyDispatchBucket('permission')).toBe('needs-you')
    expect(classifyDispatchBucket('unconfirmed')).toBe('needs-you')
    expect(classifyDispatchBucket('working')).toBe('running')
    expect(classifyDispatchBucket('monitoring')).toBe('running')
    // Historical open/idle workspaces ('active', 'done', 'inactive', 'idle') must NOT count as running
    expect(classifyDispatchBucket('active')).toBe('completed')
    expect(classifyDispatchBucket('done')).toBe('completed')
    expect(classifyDispatchBucket('inactive')).toBe('completed')
    expect(classifyDispatchBucket('idle')).toBe('completed')

    const entries: BotDispatchEntry[] = [
      {
        id: '1',
        worktreeId: 'wt-1',
        botId: 'bot-alpha',
        itemUid: 'item-1',
        title: 'Fix sidebar gap',
        projectName: 'Tavro',
        agentType: 'codex',
        status: 'working',
        bucket: 'running',
        summary: 'Editing VirtualizedWorktreeViewport',
        updatedAt: 400
      },
      {
        id: '2',
        worktreeId: 'wt-2',
        botId: 'bot-alpha',
        itemUid: 'item-2',
        title: 'Approve migration',
        projectName: 'Tavro',
        agentType: 'claude',
        status: 'permission',
        bucket: 'needs-you',
        summary: 'Needs confirmation to run migration',
        updatedAt: 300
      },
      {
        id: '3',
        worktreeId: 'wt-3',
        botId: 'bot-alpha',
        itemUid: null,
        title: 'Audit lint',
        projectName: 'Tavro',
        agentType: 'antigravity',
        status: 'idle',
        bucket: 'completed',
        summary: '0 warnings',
        updatedAt: 100
      }
    ]

    const grouped = groupBotDispatches(entries)
    expect(grouped.running).toHaveLength(1)
    expect(grouped.needsYou).toHaveLength(1)
    expect(grouped.completed).toHaveLength(1)
    expect(grouped.active.map((row) => row.id)).toEqual(['2', '1'])
    expect(filterDispatches(grouped, ' CLAUDE ').active.map((row) => row.id)).toEqual(['2'])
    expect(filterDispatches(grouped, 'audit').completed.map((row) => row.id)).toEqual(['3'])
    expect(filterDispatches(grouped, 'tavro').totalCount).toBe(3)
    expect(classifyDispatchBucket('failed')).toBe('completed')
    expect(grouped.totalCount).toBe(3)
  })
})
