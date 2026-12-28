import { expect, test } from 'vitest'
import { applyAgentSessionRecordCommand } from './agent-session-record-command'
import { foundAgentSessionRecord } from './agent-session-record-founding'

test('only an unused chat can replace the launch identity under its existing session lease', () => {
  const draft = foundAgentSessionRecord(
    {
      sessionId: 'draft',
      location: {
        executionHostId: 'local',
        workspaceId: 'repo',
        workspaceKind: 'folder',
        wslDistro: null
      },
      provider: 'codex',
      accountHome: { variable: 'CODEX_HOME', path: '/home/a' },
      options: { model: 'first' },
      conversationName: 'Research'
    },
    { claimKeyId: 'draft-claim', now: 1 }
  )
  const change = {
    kind: 'switch-draft',
    now: 2,
    prewarmedDraft: true,
    launch: {
      provider: 'claude',
      accountHome: { variable: 'CLAUDE_CONFIG_DIR', path: '/home/b' },
      options: { model: 'second', effort: 'high' },
      modelPicked: true
    }
  } as const
  const { record } = applyAgentSessionRecordCommand(draft, change)
  expect(record).toMatchObject({
    sessionId: 'draft',
    conversationName: 'Research',
    createdAt: 1,
    updatedAt: 2,
    lease: { claimKeyId: 'draft-claim', claimStatus: 'released' },
    provider: 'claude',
    accountHome: { variable: 'CLAUDE_CONFIG_DIR', path: '/home/b' },
    options: { model: 'second', effort: 'high' }
  })
  expect(() =>
    applyAgentSessionRecordCommand({ ...draft, lastTurn: { state: 'settled', at: 2 } }, change)
  ).toThrow('history')
  expect(() =>
    applyAgentSessionRecordCommand(
      { ...draft, lease: { ...draft.lease, unreconciled: true } },
      change
    )
  ).toThrow('still running')
})
