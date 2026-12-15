// @vitest-environment happy-dom

import {
  cleanup,
  fireEvent,
  render,
  renderHook,
  act,
  screen,
  waitFor
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  BotWorkerQuotaFallbackBlock,
  BotWorkerQuotaFallbackChoice
} from '../../../../shared/bots/bot-worker-quota-fallback'
import type { BotItemLinkView } from '../../../../shared/bots/bot-items'
import { collectBotWorkerQuotaFallbacks } from '../../../../shared/bots/bot-worker-quota-fallback'
import { makeTestBotItem } from '../../../../shared/bots/bot-item.test-fixture'
import { createEmptyRateLimitState } from '../../../../shared/agent-usage/rate-limits/rate-limit-state-factory'
import { getDefaultSettings } from '../../../../shared/tavro-profiles/constants'
import { useAppStore } from '@/store'
import { BotWorkerQuotaFallbackCard } from './BotWorkerQuotaFallbackCard'
import { BotWorkerQuotaFallbackSection } from './BotWorkerQuotaFallbackSection'
import {
  dismissBotQuotaFallback,
  resetBotQuotaFallbackDismissals,
  useDismissedBotQuotaFallbacks
} from './bot-quota-fallback-dismissals'

const reset = Date.parse('2026-12-15T15:00:00Z')

const block: BotWorkerQuotaFallbackBlock = {
  id: 'quota:dispatch-1',
  dispatchId: 'dispatch-1',
  itemUid: 'uid-1',
  itemNumber: 4,
  taskTitle: 'Fix billing',
  workerTitle: 'Fix billing',
  itemTitle: 'Ship billing fix',
  agent: 'codex',
  providerLabel: 'codex',
  model: 'model-a',
  effort: 'low',
  reasonKind: 'quota-exceeded',
  reasonDetail: 'Individual quota reached',
  resetsAt: reset,
  autoContinue: false
}

const providerA = {
  id: `ccs-${'a'.repeat(64)}`,
  name: 'API one',
  current: true,
  authentication: 'api' as const,
  models: [{ id: 'model-a', label: 'Model A', reasoningLevels: ['low', 'medium'] }]
}
const providerB = {
  id: `ccs-${'b'.repeat(64)}`,
  name: 'API two',
  current: false,
  authentication: 'api' as const,
  models: [
    { id: 'model-b', label: 'Model B', reasoningLevels: ['low', 'high'] },
    { id: 'model-c', label: 'Model C', reasoningLevels: ['low', 'high'] }
  ]
}
const zeroAccount = {
  id: 'account:zero',
  name: 'Zero account',
  current: true,
  authentication: 'official' as const,
  subscription: true as const,
  models: []
}

const pointerShims = ['hasPointerCapture', 'setPointerCapture', 'releasePointerCapture'] as const

beforeEach(() => {
  for (const key of pointerShims) {
    if (!(key in HTMLElement.prototype)) {
      Object.defineProperty(HTMLElement.prototype, key, {
        configurable: true,
        value: () => false
      })
    }
  }
  if (!('scrollIntoView' in HTMLElement.prototype)) {
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: () => {}
    })
  }
  useAppStore.setState({
    rateLimits: createEmptyRateLimitState(),
    settings: getDefaultSettings('/tmp')
  })
  Object.defineProperty(window, 'api', {
    configurable: true,
    writable: true,
    value: {
      ccSwitch: {
        list: async (app: string) => (app === 'codex' ? [providerA, providerB] : []),
        accounts: async (app: string) => (app === 'claude' ? [zeroAccount] : []),
        officialModels: async () => ({ models: [], error: null, nextCheckAt: 0 })
      }
    }
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  resetBotQuotaFallbackDismissals()
})

async function pickOption(label: string, option: string): Promise<void> {
  const trigger = screen.getByRole('combobox', { name: label })
  fireEvent.keyDown(trigger, { key: 'ArrowDown' })
  const item = await screen.findByRole('option', { name: option })
  fireEvent.click(item)
  await waitFor(() => expect(screen.queryByRole('option', { name: option })).toBeNull())
}

describe('BotWorkerQuotaFallbackCard', () => {
  it('shows the blocked task, original configuration, reset countdown and API labels', async () => {
    render(<BotWorkerQuotaFallbackCard block={block} onConfirm={() => {}} />)
    expect(screen.getByText(/Blocked task: Fix billing/)).toBeTruthy()
    expect(screen.getByText(/Original configuration:/)).toBeTruthy()
    expect(screen.getByText('model-a')).toBeTruthy()
    expect(screen.getByText('low')).toBeTruthy()
    expect(screen.getByText(/Individual quota reached/)).toBeTruthy()
    expect(screen.getByText(/Resets in/)).toBeTruthy()
    await waitFor(() => expect(screen.getAllByText('API')).toHaveLength(2))
    expect(await screen.findByText(/Will dispatch to:/)).toBeTruthy()
  })

  it('switches provider, model and effort, then confirms the exact routed choice', async () => {
    const onConfirm = vi.fn(async (_choice: BotWorkerQuotaFallbackChoice) => {})
    render(<BotWorkerQuotaFallbackCard block={block} onConfirm={onConfirm} />)
    await waitFor(() => expect(screen.getAllByRole('radio', { name: /API two/ })).toBeTruthy())

    fireEvent.click(screen.getByRole('radio', { name: /API two/ }))
    await pickOption('Model', 'Model C')
    fireEvent.click(screen.getByRole('radio', { name: 'High' }))

    fireEvent.click(screen.getByRole('button', { name: 'Confirm and continue dispatching' }))
    await waitFor(() =>
      expect(onConfirm).toHaveBeenCalledWith({
        agent: 'codex',
        providerId: providerB.id,
        providerName: 'API two',
        model: 'model-c',
        effort: 'high'
      })
    )
    const status = await screen.findByRole('status')
    expect(status.textContent).toContain('Switched to Codex · API two · Model C · High')
    expect(screen.queryByRole('button', { name: 'Confirm and continue dispatching' })).toBeNull()
    expect(screen.getByText('Running')).toBeTruthy()
  })

  it('shows remaining quota for official accounts and disables an exhausted 0% account', async () => {
    useAppStore.setState({
      rateLimits: createEmptyRateLimitState({
        inactiveClaudeAccounts: [
          {
            accountId: 'zero',
            updatedAt: 1,
            isFetching: false,
            rateLimits: {
              provider: 'claude',
              session: {
                usedPercent: 100,
                windowMinutes: 300,
                resetsAt: reset,
                resetDescription: null
              },
              weekly: null,
              updatedAt: 1,
              error: null,
              status: 'ok'
            }
          }
        ]
      })
    })
    render(
      <BotWorkerQuotaFallbackCard block={{ ...block, agent: 'claude' }} onConfirm={() => {}} />
    )
    const zero = await screen.findByRole('radio', { name: /Zero account/ })
    expect((zero as HTMLButtonElement).disabled).toBe(true)
    expect(zero.textContent).toContain('0%')
    expect(screen.getByRole('radio', { name: /API one/ })).toBeTruthy()
  })
})

describe('BotWorkerQuotaFallbackSection', () => {
  it('renders nothing without quota blockers', () => {
    const onConfirm = vi.fn(async () => {})
    const view = render(<BotWorkerQuotaFallbackSection blocks={[]} onConfirm={onConfirm} />)
    expect(view.container.querySelector('[data-bot-quota-fallbacks]')).toBeNull()
  })

  it('dismisses a card through the shared dismissal store and stops counting it', () => {
    const onConfirm = vi.fn(async () => {})
    const onDismiss = vi.fn()
    render(
      <BotWorkerQuotaFallbackSection blocks={[block]} onConfirm={onConfirm} onDismiss={onDismiss} />
    )
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }))
    expect(onDismiss).toHaveBeenCalledWith(block.id)
    expect(screen.queryByText('Fix billing')).toBeNull()

    const { result } = renderHook(() => useDismissedBotQuotaFallbacks('local:bot-1'))
    expect(result.current.size).toBe(0)
    act(() => dismissBotQuotaFallback('local:bot-1', block.id))
    expect(result.current.has(block.id)).toBe(true)
  })

  it('does not mount a card for a worker that failed on a network error', () => {
    const link: BotItemLinkView = {
      kind: 'dispatch',
      ref: 'dispatch-1',
      latest: null,
      title: 'Worker',
      state: 'failed',
      host: null,
      startedAt: 1,
      settledAt: 2,
      report: null,
      reason: '502 Bad Gateway',
      pr: null
    }
    const blocks = collectBotWorkerQuotaFallbacks({
      stops: [],
      workers: [{ dispatchId: 'dispatch-1', title: 'Fix billing', agent: 'codex' }],
      items: [makeTestBotItem(1, { title: 'Ship billing fix', links: [link] })]
    })
    const view = render(
      <BotWorkerQuotaFallbackSection blocks={blocks} onConfirm={async () => {}} />
    )
    expect(blocks).toHaveLength(0)
    expect(view.container.querySelector('[data-bot-quota-fallbacks]')).toBeNull()
  })
})
