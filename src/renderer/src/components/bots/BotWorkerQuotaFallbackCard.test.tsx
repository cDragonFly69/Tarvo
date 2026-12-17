// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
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
import { resetBotQuotaFallbackDismissals } from './bot-quota-fallback-dismissals'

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
  providerLabel: 'API one',
  model: 'model-a',
  effort: 'low',
  reasonKind: 'quota-exceeded',
  reasonDetail: 'Individual quota reached',
  resetsAt: reset,
  autoContinue: false
}

const apiOne = {
  id: `ccs-${'a'.repeat(64)}`,
  name: 'API one',
  current: true,
  authentication: 'api' as const,
  models: [{ id: 'model-a', label: 'Model A', reasoningLevels: ['low', 'medium'] }]
}
const backupAccount = {
  id: 'account:backup',
  name: 'Backup account',
  current: false,
  authentication: 'official' as const,
  subscription: true as const,
  models: [{ id: 'model-a', label: 'Model A', reasoningLevels: ['low', 'medium', 'high'] }]
}
const apiTwo = {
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
  models: [{ id: 'claude-zero', label: 'Claude Zero', reasoningLevels: ['low'] }]
}
const antigravityMain = {
  id: 'antigravity-account:ag-main',
  name: 'Antigravity Main',
  current: true,
  authentication: 'official' as const,
  subscription: true as const,
  models: [
    { id: 'gemini-4-neon', label: 'Gemini 4 Neon', reasoningLevels: ['low', 'medium', 'high'] }
  ]
}

const pointerShims = ['hasPointerCapture', 'setPointerCapture', 'releasePointerCapture'] as const

function baseRateLimits() {
  const limits = createEmptyRateLimitState({
    inactiveCodexAccounts: [
      {
        accountId: 'backup',
        updatedAt: 1,
        isFetching: false,
        rateLimits: {
          provider: 'codex',
          session: {
            usedPercent: 25,
            windowMinutes: 300,
            resetsAt: reset,
            resetDescription: null
          },
          weekly: {
            usedPercent: 55,
            windowMinutes: 10_080,
            resetsAt: reset,
            resetDescription: null
          },
          updatedAt: 1,
          error: null,
          status: 'ok'
        }
      }
    ],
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
  limits.antigravity = {
    provider: 'antigravity',
    session: { usedPercent: 10, windowMinutes: 300, resetsAt: reset, resetDescription: null },
    weekly: { usedPercent: 20, windowMinutes: 10_080, resetsAt: reset, resetDescription: null },
    updatedAt: 1,
    error: null,
    status: 'ok'
  }
  return limits
}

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
    rateLimits: baseRateLimits(),
    settings: getDefaultSettings('/tmp')
  })
  Object.defineProperty(window, 'api', {
    configurable: true,
    writable: true,
    value: {
      ccSwitch: {
        list: async (app: string) =>
          app === 'codex'
            ? [apiOne, backupAccount, apiTwo]
            : app === 'antigravity'
              ? [antigravityMain]
              : [],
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
  it('shows the quota header, blocked task, original configuration and reset countdown', async () => {
    render(<BotWorkerQuotaFallbackCard block={block} onConfirm={() => {}} />)
    expect(screenText()).toContain('API one quota reached · Choose how to switch')
    expect(screenText()).toContain('Blocked task: Fix billing')
    expect(screenText()).toContain('Original configuration:')
    expect(screenText()).toContain('Resets in')
    expect(screenText()).toContain('Individual quota reached')
    await waitFor(() => expect(document.querySelector('[data-quota-quick-candidate]')).toBeTruthy())
  })

  it('shows quota badges on quick recommendations and hands over in one click', async () => {
    const onConfirm = vi.fn(async (_choice: BotWorkerQuotaFallbackChoice) => {})
    render(<BotWorkerQuotaFallbackCard block={block} onConfirm={onConfirm} />)
    const quick = await waitFor(() => {
      const found = document.querySelector(
        `[data-quota-quick-candidate="codex:account:backup"]`
      ) as HTMLButtonElement | null
      expect(found).toBeTruthy()
      return found!
    })
    expect(quick.textContent).toContain('Backup account')
    expect(quick.textContent).toContain('5h 75%')
    expect(quick.textContent).toContain('Weekly 45%')
    expect(document.querySelector(`[data-quota-quick-candidate="codex:${apiOne.id}"]`)).toBeNull()
    fireEvent.click(quick)
    await waitFor(() =>
      expect(onConfirm).toHaveBeenCalledWith({
        agent: 'codex',
        providerId: 'account:backup',
        accountId: 'backup',
        providerName: 'Backup account',
        accountName: 'Backup account',
        model: 'model-a',
        effort: 'low'
      })
    )
    expect(await waitFor(() => document.querySelector('[role="status"]'))).toBeTruthy()
    await waitFor(() =>
      expect(screenText()).toContain('Switched to Codex · Backup account · Model A · Low')
    )
  })

  it('expands free selection over every configured provider, account, model and effort', async () => {
    const onConfirm = vi.fn(async (_choice: BotWorkerQuotaFallbackChoice) => {})
    render(<BotWorkerQuotaFallbackCard block={block} onConfirm={onConfirm} />)
    fireEvent.click(document.querySelector('[data-quota-free-toggle]')!)
    expect(document.querySelector('[data-worker-quota-switch-free]')).toBeTruthy()

    const providerTrigger = document.querySelector(
      '[role="combobox"][aria-label="Provider"]'
    ) as HTMLElement
    fireEvent.keyDown(providerTrigger, { key: 'ArrowDown' })
    const providers = await waitFor(() => {
      const options = [...document.querySelectorAll('[role="option"]')].map(
        (option) => option.textContent ?? ''
      )
      for (const label of [
        'Claude',
        'Codex',
        'Antigravity',
        'OpenCode',
        'Cursor',
        'Grok',
        'MiniMax',
        'ZCode'
      ]) {
        expect(options).toContain(label)
      }
      return options
    })
    expect(providers.length).toBeGreaterThanOrEqual(8)
    fireEvent.click(
      [...document.querySelectorAll('[role="option"]')].find(
        (option) => option.textContent === 'Claude'
      )!
    )

    await pickOption('Provider', 'Codex')
    await pickOption('Account / API provider', 'API two')
    await pickOption('Model', 'Model C')
    fireEvent.click(screen.getByRole('radio', { name: 'High' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm handover' }))
    await waitFor(() =>
      expect(onConfirm).toHaveBeenCalledWith({
        agent: 'codex',
        providerId: apiTwo.id,
        providerName: 'API two',
        model: 'model-c',
        effort: 'high'
      })
    )
    await waitFor(() =>
      expect(document.querySelector('[role="status"]')?.textContent).toContain(
        'Switched to Codex · API two · Model C · High'
      )
    )
  })

  it('lets a free selection pick another engine with a typed model id', async () => {
    const onConfirm = vi.fn(async (_choice: BotWorkerQuotaFallbackChoice) => {})
    render(<BotWorkerQuotaFallbackCard block={block} onConfirm={onConfirm} />)
    fireEvent.click(document.querySelector('[data-quota-free-toggle]')!)
    await waitFor(() =>
      expect(document.querySelector('[role="combobox"][aria-label="Provider"]')).toBeTruthy()
    )
    await pickOption('Provider', 'OpenCode')
    const input = await waitFor(() => {
      const found = document.querySelector('input[aria-label="Model"]') as HTMLInputElement | null
      expect(found).toBeTruthy()
      return found!
    })
    fireEvent.change(input, { target: { value: 'opencode/custom-model' } })
    fireEvent.click(screen.getByRole('button', { name: 'Confirm handover' }))
    await waitFor(() =>
      expect(onConfirm).toHaveBeenCalledWith({
        agent: 'opencode',
        providerName: 'OpenCode',
        accountName: 'System default',
        model: 'opencode/custom-model'
      })
    )
  })

  it('keeps another engine active account in quick recommendations while Codex is exhausted', async () => {
    render(<BotWorkerQuotaFallbackCard block={block} onConfirm={() => {}} />)
    const quick = await waitFor(() => {
      const found = document.querySelector(
        '[data-quota-quick-candidate="antigravity:antigravity-account:ag-main"]'
      ) as HTMLButtonElement | null
      expect(found).toBeTruthy()
      return found!
    })
    expect(quick.textContent).toContain('Antigravity Main')
    expect(quick.textContent).toContain('90%')
  })

  it('reports a real not-scheduled wait outcome', async () => {
    const onWait = vi.fn(async () => ({
      action: 'wait' as const,
      ok: true as const,
      scheduled: false,
      reason: 'no-cut'
    }))
    render(<BotWorkerQuotaFallbackCard block={block} onConfirm={async () => {}} onWait={onWait} />)
    fireEvent.click(document.querySelector('[data-quota-wait-reset]')!)
    await waitFor(() => expect(onWait).toHaveBeenCalledWith(block))
    await waitFor(() =>
      expect(document.querySelector('[role="status"]')?.textContent).toContain(
        'Auto-continue could not be scheduled'
      )
    )
  })

  it('offers wait-for-reset and stop-task secondary actions', async () => {
    const onWait = vi.fn(async () => {})
    const { unmount } = render(
      <BotWorkerQuotaFallbackCard block={block} onConfirm={async () => {}} onWait={onWait} />
    )
    fireEvent.click(document.querySelector('[data-quota-wait-reset]')!)
    await waitFor(() => expect(onWait).toHaveBeenCalledWith(block))
    await waitFor(() =>
      expect(document.querySelector('[role="status"]')?.textContent).toContain(
        'Auto-continue is on'
      )
    )
    unmount()

    const onStop = vi.fn(async () => {})
    render(<BotWorkerQuotaFallbackCard block={block} onConfirm={async () => {}} onStop={onStop} />)
    fireEvent.click(document.querySelector('[data-quota-stop-task]')!)
    await waitFor(() => expect(onStop).toHaveBeenCalledWith(block))
    await waitFor(() =>
      expect(document.querySelector('[role="status"]')?.textContent).toContain(
        'The paused task was stopped and closed'
      )
    )
  })

  it('disables an exhausted 0% account in the free account list', async () => {
    render(
      <BotWorkerQuotaFallbackCard block={{ ...block, agent: 'claude' }} onConfirm={() => {}} />
    )
    fireEvent.click(document.querySelector('[data-quota-free-toggle]')!)
    const trigger = document.querySelector(
      '[role="combobox"][aria-label="Account / API provider"]'
    ) as HTMLElement
    fireEvent.keyDown(trigger, { key: 'ArrowDown' })
    const zero = await waitFor(() => {
      const found = [...document.querySelectorAll('[role="option"]')].find((option) =>
        option.textContent?.includes('Zero account')
      )
      expect(found).toBeTruthy()
      return found!
    })
    expect(zero.getAttribute('aria-disabled')).toBe('true')
    expect(zero.textContent).toContain('Quota reached')
    expect(document.querySelector('[data-quota-quick-candidate*="zero"]')).toBeNull()
  })
})

function screenText(): string {
  return document.body.textContent ?? ''
}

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
    expect(document.querySelector('[data-worker-quota-switch-card]')).toBeNull()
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
