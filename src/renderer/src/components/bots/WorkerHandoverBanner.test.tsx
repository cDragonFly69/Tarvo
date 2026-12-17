// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { Bot } from '../../../../shared/bot-types'
import type { BotActivity } from '../../../../shared/bots/bot-activity-model'
import { recordedWorkerRow } from '../../../../shared/bots/bot-activity-recorded-workers'
import type { BotChatTreeWorker } from '../../../../shared/bots/bot-chat-tree'
import {
  botChatTreeDispatchWorker,
  botChatTreeWorkerState
} from '../../../../shared/bots/bot-chat-tree-model'
import { makeTestBotItem } from '../../../../shared/bots/bot-item.test-fixture'
import type { BotItemLinkView } from '../../../../shared/bots/bot-items'
import type { OrchestrationSessionWorker } from '../../../../shared/orchestration-session-workers'
import type { WorkerHandover } from '../../../../shared/workers/worker-handover'
import type { BotDispatchEntry } from './dispatches/bot-dispatches-model'
import { groupBotDispatches, workerBucket } from './dispatches/bot-dispatches-model'
import { BotChatTreeWorkerRow } from './BotChatTreeWorkerRow'
import { botItemWorkerRow } from '../../../../shared/bots/bot-item-worker-row'
import { BotItemActivityContext, BotItemWorkers } from './items/BotItemWorkers'
import { WorkerHandoverBanner } from './WorkerHandoverBanner'
import { workerHandoverOpener } from './worker-handover-open'
import { BotSubsessionUnifiedHeaderView } from './dispatches/BotSubsessionUnifiedHeader'
import { subsessionWorkerHandover } from './dispatches/subsession-handover'

const openWorker = vi.hoisted(() => vi.fn())
vi.mock('@/lib/open-orchestration-worker', () => ({
  openOrchestrationWorker: openWorker,
  revealWorkerPane: vi.fn()
}))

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
  linear: null,
  github: null,
  chatSessionId: null,
  createdAt: 1,
  updatedAt: 1
}
const START = 1_700_000_000_000
const handover: WorkerHandover = {
  handedOverTo: {
    dispatchId: 'ctx_new',
    sessionId: 'chat-new',
    terminalId: 'structured:new',
    title: 'Continue billing fix',
    agent: 'codex',
    providerLabel: 'Work account',
    model: 'gpt-5.5',
    effort: 'high',
    worktreeId: 'wt-new',
    host: 'local'
  },
  reason: 'quota-paused',
  at: START
}

function oldWorker(
  overrides: Partial<OrchestrationSessionWorker> = {}
): OrchestrationSessionWorker {
  return {
    dispatchId: 'ctx_old',
    taskId: 'task-1',
    runId: 'run-1',
    title: 'Billing fix',
    agent: 'codex',
    state: 'failed',
    liveness: 'exited',
    host: 'local',
    worktreeId: 'wt-old',
    paneKey: null,
    chatSessionId: null,
    startedAt: START,
    settledAt: START + 60_000,
    handover,
    ...overrides
  }
}

function itemLink(): Extract<BotItemLinkView, { kind: 'dispatch' }> {
  return {
    kind: 'dispatch',
    ref: 'ctx_old',
    latest: 'ctx_old',
    title: 'Billing fix',
    state: 'failed',
    host: null,
    startedAt: START,
    settledAt: START + 60_000,
    report: null,
    pr: null,
    handover
  }
}

afterEach(() => {
  cleanup()
  openWorker.mockClear()
})

describe('WorkerHandoverBanner', () => {
  it('shows the replacement, provider icon and identity then opens its session on click', () => {
    const onOpen = vi.fn()
    const { container } = render(<WorkerHandoverBanner handover={handover} onOpen={onOpen} />)
    const banner = container.querySelector<HTMLButtonElement>('[data-worker-handover="ctx_new"]')!
    expect(banner).not.toBeNull()
    expect(banner.getAttribute('data-worker-handover-reason')).toBe('quota-paused')
    expect(banner.title).toBe('Quota paused handover')
    expect(banner.textContent).toContain('Handed over to')
    expect(banner.textContent).toContain('Continue billing fix')
    expect(banner.textContent).toContain('Work account · gpt-5.5 · high')
    expect(banner.textContent).toContain('Jump to session')
    expect(banner.querySelector('[data-worker-handover-icon] svg')).not.toBeNull()
    fireEvent.click(banner)
    expect(onOpen).toHaveBeenCalledTimes(1)
  })

  it('shows a model-only replacement name once when the title is empty', () => {
    const modelOnly: WorkerHandover = {
      ...handover,
      handedOverTo: {
        ...handover.handedOverTo,
        title: '   ',
        model: 'gpt-5.5',
        effort: 'high'
      }
    }
    const { container } = render(<WorkerHandoverBanner handover={modelOnly} onOpen={() => {}} />)
    const banner = container.querySelector<HTMLButtonElement>('[data-worker-handover="ctx_new"]')!
    expect(banner.textContent).toContain('gpt-5.5')
    expect(banner.textContent?.match(/gpt-5\.5/g)).toHaveLength(1)
    expect(banner.textContent).toContain('Work account · high')
  })

  it('is a disabled banner without a click handler', () => {
    render(<WorkerHandoverBanner handover={handover} />)
    const banner = screen.getByRole('button', { name: /Handed over to/ }) as HTMLButtonElement
    expect(banner.disabled).toBe(true)
  })
})

describe('workerHandoverOpener', () => {
  it('focuses the replacement worker tab through the existing worker navigation', () => {
    const open = workerHandoverOpener(BOT, handover)
    expect(open).not.toBeNull()
    open?.()
    expect(openWorker).toHaveBeenCalledWith(
      {
        dispatchId: 'ctx_new',
        title: 'Continue billing fix',
        worktreeId: 'wt-new',
        chatSessionId: 'chat-new',
        host: 'local'
      },
      { kind: 'local' }
    )
  })
})

describe('handover on worker surfaces', () => {
  it('renders the banner under an item worker row and jumps to the replacement', () => {
    const worker = oldWorker()
    const activity: BotActivity = {
      workers: [],
      inProgress: [],
      completed: [recordedWorkerRow(worker, { kind: 'chat' }, null)],
      automations: [],
      waits: []
    }
    const item = makeTestBotItem(1, { links: [itemLink()] })
    const { container } = render(
      <TooltipProvider>
        <BotItemActivityContext value={activity}>
          <BotItemWorkers bot={BOT} item={item} chat="Home Chat" />
        </BotItemActivityContext>
      </TooltipProvider>
    )
    const banner = container.querySelector<HTMLButtonElement>('[data-worker-handover="ctx_new"]')!
    expect(banner).not.toBeNull()
    expect(banner.textContent).toContain('Continue billing fix')
    expect(screen.queryByRole('button', { name: /Stop/ })).toBeNull()
    fireEvent.click(banner)
    expect(openWorker).toHaveBeenCalledWith(
      expect.objectContaining({ dispatchId: 'ctx_new', chatSessionId: 'chat-new' }),
      { kind: 'local' }
    )
  })

  it('renders the banner under a subsession header', () => {
    const onOpen = vi.fn()
    const { container } = render(
      <BotSubsessionUnifiedHeaderView
        bot={BOT}
        origin={null}
        state={null}
        nowMs={START}
        onKeepOpen={vi.fn()}
        onReturn={vi.fn()}
        handover={handover}
        onOpenHandover={onOpen}
        actions={<span />}
      />
    )
    const banner = container.querySelector<HTMLButtonElement>('[data-worker-handover="ctx_new"]')!
    expect(banner).not.toBeNull()
    expect(container.querySelector('[data-bot-subsession-handover]')).not.toBeNull()
    fireEvent.click(banner)
    expect(onOpen).toHaveBeenCalledTimes(1)
  })

  it('renders the banner under a chat tree worker row', () => {
    const worker: BotChatTreeWorker = {
      key: 'worker:ctx_old',
      title: 'Billing fix',
      state: 'done',
      startedAt: START,
      settledAt: START + 60_000,
      worktreeId: 'wt-old',
      dispatchId: 'ctx_old',
      host: 'local',
      agent: 'codex',
      handover
    }
    const { container } = render(
      <TooltipProvider>
        <BotChatTreeWorkerRow bot={BOT} worker={worker} chat="Home Chat" />
      </TooltipProvider>
    )
    const banner = container.querySelector<HTMLButtonElement>('[data-worker-handover="ctx_new"]')!
    expect(banner).not.toBeNull()
    fireEvent.click(banner)
    expect(openWorker).toHaveBeenCalledTimes(1)
  })

  it('never shows a self-referencing banner to a replacement in the old worker worktree', () => {
    const shared = {
      dispatchId: 'ctx_old',
      chatSessionId: 'chat-old',
      handover: {
        ...handover,
        handedOverTo: { ...handover.handedOverTo, sessionId: 'chat-new', dispatchId: 'ctx_new' }
      }
    }
    const target = {
      dispatchId: 'ctx_new',
      chatSessionId: 'chat-new',
      worktreeId: 'wt-old'
    }
    const chats = [{ running: [], finished: [target, shared] }]
    expect(subsessionWorkerHandover(chats, { sessionId: 'chat-new' })).toBeNull()
    expect(
      subsessionWorkerHandover(chats, { sessionId: 'chat-new', dispatchId: 'ctx_new' })
    ).toBeNull()
    expect(subsessionWorkerHandover(chats, { sessionId: 'chat-old' })).toEqual(shared.handover)
    expect(subsessionWorkerHandover(chats, { dispatchId: 'ctx_old' })).toEqual(shared.handover)
    // Worktree alone is never proof: a different session in the same workspace gets no banner.
    expect(subsessionWorkerHandover(chats, { sessionId: 'chat-other' })).toBeNull()
  })

  it('treats a handed-over worker as done and out of the active list', () => {
    expect(botItemWorkerRow(itemLink(), oldWorker()).state).toBe('done')
    expect(botItemWorkerRow(itemLink()).state).toBe('done')
    expect(botChatTreeWorkerState(oldWorker({ state: 'working', settledAt: null }))).toBe('done')
    const treeWorker = botChatTreeDispatchWorker(
      {
        dispatch: {
          id: 'ctx_old',
          chatId: 'home',
          settled: false,
          failed: true,
          at: START,
          worktreeId: 'wt-old'
        },
        chatId: 'home'
      },
      oldWorker({ state: 'working', settledAt: null })
    )
    expect(treeWorker.state).toBe('done')
    expect(treeWorker.handover).toEqual(handover)
    expect(
      workerBucket(
        'working',
        recordedWorkerRow(oldWorker({ state: 'working', settledAt: null }), { kind: 'chat' }, null),
        true
      )
    ).toBe('completed')
    const entry = {
      id: 'ctx_old',
      worktreeId: 'wt-old',
      botId: BOT.id,
      itemUid: null,
      title: 'Billing fix',
      projectName: null,
      agentType: 'codex',
      status: 'working' as const,
      bucket: 'completed' as const,
      summary: null,
      updatedAt: START,
      handover
    } satisfies BotDispatchEntry
    const grouped = groupBotDispatches([entry])
    expect(grouped.active).toEqual([])
    expect(grouped.completed).toHaveLength(1)
  })
})
