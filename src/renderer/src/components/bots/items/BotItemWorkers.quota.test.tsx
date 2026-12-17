// @vitest-environment happy-dom

import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { Bot } from '../../../../../shared/bot-types'
import type { BotActivity } from '../../../../../shared/bots/bot-activity-model'
import type { BotWorkerQuotaFallbackBlock } from '../../../../../shared/bots/bot-worker-quota-fallback'
import type { BotItemLinkView } from '../../../../../shared/bots/bot-items'
import { makeTestBotItem } from '../../../../../shared/bots/bot-item.test-fixture'

const mocks = vi.hoisted(() => ({
  blocks: [] as BotWorkerQuotaFallbackBlock[]
}))

vi.mock('../use-bot-now', () => ({
  useBotNow: () => ({
    quotaFallbacks: mocks.blocks,
    submitQuotaFallback: async () => {},
    waitQuotaFallback: async () => ({ action: 'wait', ok: true, scheduled: true }),
    stopQuotaFallback: async () => {},
    dismissQuotaFallback: () => {}
  })
}))

vi.mock('../BotWorkerQuotaFallbackCard', () => ({
  BotWorkerQuotaFallbackCard: ({ block }: { block: BotWorkerQuotaFallbackBlock }) => (
    <div data-worker-quota-switch-card="" data-block-id={block.id} />
  )
}))

import { BotItemActivityContext, BotItemWorkers } from './BotItemWorkers'

const BOT = {
  id: 'bot-1',
  hostId: 'local',
  folderWorkspaceId: 'w1'
} as unknown as Bot

const EMPTY_ACTIVITY: BotActivity = {
  workers: [],
  inProgress: [],
  completed: [],
  automations: [],
  waits: []
}

function dispatchLink(ref: string, latest: string, title: string): BotItemLinkView {
  return {
    kind: 'dispatch',
    ref,
    latest,
    title,
    state: 'working',
    host: null,
    startedAt: 1,
    settledAt: null,
    report: null,
    reason: null,
    pr: null
  }
}

function quotaBlock(
  itemUid: string,
  dispatchId: string,
  sessionId: string
): BotWorkerQuotaFallbackBlock {
  return {
    id: `quota:${dispatchId}:${sessionId}`,
    dispatchId,
    itemUid,
    itemNumber: 1,
    taskTitle: 'Worker A',
    workerTitle: 'Worker A',
    itemTitle: 'Multi worker item',
    agent: 'codex',
    providerLabel: 'Work account',
    model: 'gpt-5.5',
    effort: 'high',
    reasonKind: 'quota-exceeded',
    reasonDetail: 'Individual quota reached',
    autoContinue: false,
    sessionId
  }
}

beforeEach(() => {
  mocks.blocks = []
})

afterEach(cleanup)

describe('BotItemWorkers quota switch card placement', () => {
  it('mounts exactly one card on the matching dispatch row, never on sibling rows by itemUid', () => {
    const item = makeTestBotItem(1, {
      title: 'Multi worker item',
      links: [
        dispatchLink('ctx_a', 'dispatch-a', 'Worker A'),
        dispatchLink('ctx_b', 'dispatch-b', 'Worker B')
      ]
    })
    mocks.blocks = [quotaBlock(item.uid, 'dispatch-a', 'sess-a')]
    render(
      <TooltipProvider>
        <BotItemActivityContext value={EMPTY_ACTIVITY}>
          <BotItemWorkers bot={BOT} item={item} chat="Home Chat" />
        </BotItemActivityContext>
      </TooltipProvider>
    )
    expect(document.querySelectorAll('[data-worker-quota-switch-card]')).toHaveLength(1)
    expect(
      document.querySelector('[data-bot-item-worker="dispatch-a"] [data-worker-quota-switch-card]')
    ).not.toBeNull()
    expect(
      document.querySelector('[data-bot-item-worker="dispatch-b"] [data-worker-quota-switch-card]')
    ).toBeNull()
  })

  it('renders no card when only the item matches and no dispatchId or sessionId does', () => {
    const item = makeTestBotItem(1, {
      title: 'Multi worker item',
      links: [
        dispatchLink('ctx_a', 'dispatch-a', 'Worker A'),
        dispatchLink('ctx_b', 'dispatch-b', 'Worker B')
      ]
    })
    mocks.blocks = [quotaBlock(item.uid, 'dispatch-other', 'sess-other')]
    render(
      <TooltipProvider>
        <BotItemActivityContext value={EMPTY_ACTIVITY}>
          <BotItemWorkers bot={BOT} item={item} chat="Home Chat" />
        </BotItemActivityContext>
      </TooltipProvider>
    )
    expect(document.querySelectorAll('[data-worker-quota-switch-card]')).toHaveLength(0)
  })
})
