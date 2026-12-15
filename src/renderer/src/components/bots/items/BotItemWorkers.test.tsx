// @vitest-environment happy-dom

import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { Bot } from '../../../../../shared/bot-types'
import type { BotActivity } from '../../../../../shared/bots/bot-activity-model'
import { recordedWorkerRow } from '../../../../../shared/bots/bot-activity-recorded-workers'
import { botItemWorkerRow } from '../../../../../shared/bots/bot-item-link-rows'
import type { BotItemLinkView } from '../../../../../shared/bots/bot-items'
import { makeTestBotItem } from '../../../../../shared/bots/bot-item.test-fixture'
import type { OrchestrationSessionWorker } from '../../../../../shared/orchestration-session-workers'
import { BotItemActivityContext, BotItemWorkers } from './BotItemWorkers'

const BOT: Bot = {
  id: 'bot-1',
  name: 'Release bot',
  hostId: 'local',
  folder: 'release',
  folderWorkspaceId: 'w1',
  agent: 'claude',
  avatar: null,
  paused: false,
  permissionMode: 'ask',
  notifications: { needsPermission: true, taskComplete: true, couldNotFinish: true },
  members: [],
  slack: null,
  chatSessionId: null,
  linear: null,
  github: null,
  createdAt: 1,
  updatedAt: 1
}
const START = 1_700_000_000_000

function record(overrides: Partial<OrchestrationSessionWorker> = {}): OrchestrationSessionWorker {
  return {
    dispatchId: 'dispatch-1',
    taskId: 'task-1',
    runId: 'run-1',
    title: 'Fix the sidebar gap',
    agent: 'claude',
    state: 'completed',
    liveness: 'exited',
    host: 'local',
    worktreeId: null,
    paneKey: null,
    chatSessionId: null,
    startedAt: START,
    settledAt: START + 10 * 60_000,
    ...overrides
  }
}

function link(
  state: Extract<BotItemLinkView, { kind: 'dispatch' }>['state'],
  settledAt: number | null
): Extract<BotItemLinkView, { kind: 'dispatch' }> {
  return {
    kind: 'dispatch',
    ref: 'ctx_ref',
    latest: 'dispatch-1',
    title: 'Fix the sidebar gap',
    state,
    host: null,
    startedAt: START,
    settledAt,
    report: null,
    pr: null
  }
}

function renderWorkers(
  itemLink: Extract<BotItemLinkView, { kind: 'dispatch' }>,
  worker: OrchestrationSessionWorker | null
): ReturnType<typeof render> {
  const activity: BotActivity = {
    workers: [],
    inProgress: [],
    completed: worker ? [recordedWorkerRow(worker, { kind: 'chat' }, null)] : [],
    automations: [],
    waits: []
  }
  const item = makeTestBotItem(1, { links: [itemLink] })
  return render(
    <TooltipProvider>
      <BotItemActivityContext value={activity}>
        <BotItemWorkers bot={BOT} item={item} chat="Home Chat" />
      </BotItemActivityContext>
    </TooltipProvider>
  )
}

afterEach(cleanup)

describe('BotItemWorkers', () => {
  it('uses the live record when a second worker snapshot is stale but active', () => {
    renderWorkers(
      link('working', null),
      record({ state: 'completed', settledAt: START + 10 * 60_000 })
    )
    expect(screen.getByText('10 min')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Stop/ })).toBeNull()
  })

  it('allows stopping a live record even when the link snapshot already settled', () => {
    const { container } = renderWorkers(
      link('completed', START + 5 * 60_000),
      record({ state: 'working', settledAt: null })
    )
    expect(screen.getByRole('button', { name: /Stop/ })).toBeTruthy()
    expect(screen.queryByText('5 min')).toBeNull()
    expect(container.textContent).not.toContain('5 min')
  })

  it('stops timing and hiding stop when the live record is unreachable', () => {
    const { container } = renderWorkers(
      link('working', null),
      record({ state: 'unverifiable', liveness: 'unverifiable', settledAt: null })
    )
    expect(screen.queryByRole('button', { name: /Stop/ })).toBeNull()
    expect(container.textContent).not.toContain('min')
  })
})

describe('botItemWorkerRow live record', () => {
  const itemLink = link('working', null)

  it('derives the tree state from the record', () => {
    expect(botItemWorkerRow(itemLink, record({ state: 'working', settledAt: null })).state).toBe(
      'running'
    )
    expect(botItemWorkerRow(itemLink, record({ state: 'completed' })).state).toBe('done')
    expect(botItemWorkerRow(itemLink, record({ state: 'failed' })).state).toBe('failed')
    expect(botItemWorkerRow(itemLink, record({ state: 'stopped' })).state).toBe('done')
    expect(
      botItemWorkerRow(
        itemLink,
        record({ state: 'unverifiable', liveness: 'unverifiable', settledAt: null })
      ).state
    ).toBe('unreachable')
  })

  it('prefers the live record elapsed endpoint and agent', () => {
    const row = botItemWorkerRow(
      itemLink,
      record({ state: 'completed', agent: 'codex', settledAt: START + 60_000 })
    )
    expect(row.startedAt).toBe(START)
    expect(row.settledAt).toBe(START + 60_000)
    expect(row.agent).toBe('codex')
  })
})
