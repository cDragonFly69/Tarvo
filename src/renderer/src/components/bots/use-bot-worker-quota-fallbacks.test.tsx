// @vitest-environment happy-dom

import { renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Bot } from '../../../../shared/bot-types'
import type { BotItemLinkView } from '../../../../shared/bots/bot-items'
import { makeTestBotItem } from '../../../../shared/bots/bot-item.test-fixture'
import type { WorkerQuotaSwitchCandidate } from '../../../../shared/bots/worker-quota-switch'
import { getDefaultSettings } from '../../../../shared/tavro-profiles/constants'
import { useAppStore } from '@/store'
import type * as CatalogHookModule from './use-worker-quota-switch-catalog'
import type * as ActionsModule from './worker-quota-switch-actions'

const mocks = vi.hoisted(() => ({
  stops: [] as unknown[],
  chats: [] as unknown[],
  catalogs: {
    byBlockId: new Map<string, unknown>(),
    loading: false as boolean,
    error: ''
  },
  call: vi.fn(async (..._args: unknown[]) => ({ action: 'handover' as const })),
  claim: vi.fn(() => true)
}))

vi.mock('./use-bot-chat-tree', () => ({ useBotChatTree: () => ({ chats: mocks.chats }) }))
vi.mock('./use-bot-usage-limit-stops', () => ({ useBotUsageLimitStops: () => mocks.stops }))
vi.mock('./use-worker-quota-switch-catalog', async (importOriginal) => {
  const actual = await importOriginal<typeof CatalogHookModule>()
  return { ...actual, useWorkerQuotaSwitchCatalogs: () => mocks.catalogs }
})
vi.mock('./worker-quota-switch-actions', async (importOriginal) => {
  const actual = await importOriginal<typeof ActionsModule>()
  return {
    ...actual,
    callWorkerQuotaSwitch: mocks.call,
    claimWorkerQuotaAutoSwitch: mocks.claim
  }
})

import { useBotWorkerQuotaFallbacks } from './use-bot-worker-quota-fallbacks'

const HOUR = 60 * 60 * 1000
const BOT = {
  id: 'bot-1',
  hostId: 'local',
  folderWorkspaceId: 'w1',
  itemsStale: 3
} as unknown as Bot

function dispatchLink(ref: string, title: string): BotItemLinkView {
  return {
    kind: 'dispatch',
    ref,
    latest: null,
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

function candidate(agent: string, key: string): WorkerQuotaSwitchCandidate {
  return {
    key,
    agent,
    providerName: `${agent} backup`,
    model: `${agent}-model`,
    quota: [],
    remainingPercent: 60,
    exhausted: false
  }
}

function catalogFor(blockId: string, agent: string) {
  return {
    blockId,
    engines: [],
    candidates: [candidate(agent, `${agent}-backup`)],
    loading: false,
    error: ''
  }
}

function setupBlocks() {
  const now = Date.now()
  mocks.chats.splice(0, mocks.chats.length, {
    running: [
      {
        dispatchId: 'ctx_codex',
        chatSessionId: 'sess_codex',
        title: 'Codex worker',
        agent: 'codex',
        worktreeId: 'wt-1'
      },
      {
        dispatchId: 'ctx_claude',
        chatSessionId: 'sess_claude',
        title: 'Claude worker',
        agent: 'claude',
        worktreeId: 'wt-1'
      }
    ],
    finished: []
  })
  mocks.stops.splice(
    0,
    mocks.stops.length,
    {
      sessionId: 'sess_codex',
      workspaceId: 'wt-1',
      agent: 'codex',
      at: now + HOUR,
      auto: false
    },
    {
      sessionId: 'sess_claude',
      workspaceId: 'wt-1',
      agent: 'claude',
      at: now + HOUR,
      auto: false
    }
  )
  const items = [
    makeTestBotItem(1, {
      title: 'Codex work',
      status: 'working',
      links: [dispatchLink('ctx_codex', 'Codex worker')]
    }),
    makeTestBotItem(2, {
      title: 'Claude work',
      status: 'working',
      links: [dispatchLink('ctx_claude', 'Claude worker')]
    })
  ]
  return items
}

beforeEach(() => {
  useAppStore.setState({
    settings: { ...getDefaultSettings('/tmp'), workerQuotaSwitchPolicy: 'smart' }
  })
  mocks.call.mockClear()
  mocks.claim.mockClear()
  mocks.claim.mockReturnValue(true)
  mocks.catalogs = { byBlockId: new Map(), loading: false, error: '' }
})

describe('useBotWorkerQuotaFallbacks auto switch', () => {
  it('waits for the catalog to finish loading before triggering a handover', async () => {
    const items = setupBlocks()
    const blockCodex = 'quota:ctx_codex:sess_codex'
    const blockClaude = 'quota:ctx_claude:sess_claude'
    const catalogs = new Map<string, unknown>([
      [blockCodex, catalogFor(blockCodex, 'codex')],
      [blockClaude, catalogFor(blockClaude, 'claude')]
    ])
    mocks.catalogs = { byBlockId: catalogs, loading: true, error: '' }
    const { rerender } = renderHook(() => useBotWorkerQuotaFallbacks(BOT, items))
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(mocks.call).not.toHaveBeenCalled()

    mocks.catalogs = { byBlockId: catalogs, loading: false, error: '' }
    rerender()
    await waitFor(() => expect(mocks.call).toHaveBeenCalledTimes(2))
  })

  it('judges each blocked worker with its own catalog instead of the first worker catalog', async () => {
    const items = setupBlocks()
    const blockCodex = 'quota:ctx_codex:sess_codex'
    const blockClaude = 'quota:ctx_claude:sess_claude'
    mocks.catalogs = {
      byBlockId: new Map<string, unknown>([
        [blockCodex, catalogFor(blockCodex, 'codex')],
        [blockClaude, catalogFor(blockClaude, 'claude')]
      ]),
      loading: false,
      error: ''
    }
    renderHook(() => useBotWorkerQuotaFallbacks(BOT, items))
    await waitFor(() => expect(mocks.call).toHaveBeenCalledTimes(2))
    const byDispatch = new Map(
      mocks.call.mock.calls.map(([, block, input]) => [
        (block as { dispatchId: string }).dispatchId,
        input as { choice?: { agent: string }; automatic?: boolean }
      ])
    )
    expect(byDispatch.get('ctx_codex')?.choice?.agent).toBe('codex')
    expect(byDispatch.get('ctx_claude')?.choice?.agent).toBe('claude')
    expect(byDispatch.get('ctx_codex')?.automatic).toBe(true)
    expect(byDispatch.get('ctx_claude')?.automatic).toBe(true)
  })
})
