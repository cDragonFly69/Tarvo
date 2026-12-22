// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { useMemo, useState } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { i18n } from '@/i18n/i18n'
import { useAppStore } from '@/store/index'
import { createEmptyRateLimitState } from '../../../../../../shared/agent-usage/rate-limits/rate-limit-state-factory'
import type { NativeChatTextBlock } from '../../../../../../shared/native-chat/native-chat-types'
import * as accountSelection from '@/runtime/provider-accounts/observations/runtime-provider-account-selection'
import { NativeChatNoticeRow } from './NativeChatNoticeRow'
import { NativeChatFailureActionsContext } from './native-chat-failure-actions-context'
import { NativeChatQuotaSwitchPopover } from './NativeChatQuotaSwitchPopover'
import { buildStoreQuotaSwitchModels } from './quota-switch-store-items'
import type {
  QuotaSwitchAccountItem,
  QuotaSwitchModelItem,
  QuotaSwitchTab
} from './quota-switch-model'

const zhCatalog = JSON.parse(
  readFileSync(join(process.cwd(), 'src/renderer/src/i18n/locales/zh.json'), 'utf8')
)

beforeAll(async () => {
  i18n.addResourceBundle('zh', 'translation', zhCatalog, false, true)
  await i18n.changeLanguage('zh')
})

afterAll(async () => {
  i18n.removeResourceBundle('zh', 'translation')
  await i18n.changeLanguage('en')
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function makeAccounts(overrides?: Partial<Record<string, () => void>>): QuotaSwitchAccountItem[] {
  return [
    {
      id: 'acc-exhausted',
      accountId: 'acc-exhausted',
      provider: 'Codex',
      name: 'Exhausted Team',
      email: 'zero@example.com',
      remainingPercent: 0,
      sessionRemainingPercent: 0,
      weeklyRemainingPercent: 0,
      exhausted: true,
      resetsAt: Date.now() + 3600_000,
      onSelect: overrides?.exhausted ?? vi.fn()
    },
    {
      id: 'acc-mid',
      accountId: 'acc-mid',
      provider: 'Codex',
      name: 'Backup Alpha',
      email: 'alpha@example.com',
      remainingPercent: 45,
      sessionRemainingPercent: 45,
      weeklyRemainingPercent: 70,
      exhausted: false,
      resetsAt: Date.now() + 7200_000,
      onSelect: overrides?.mid ?? vi.fn()
    },
    {
      id: 'acc-top',
      accountId: 'acc-top',
      provider: 'Codex',
      name: 'Work Plus',
      email: 'work@example.com',
      remainingPercent: 88,
      sessionRemainingPercent: 88,
      weeklyRemainingPercent: 92,
      exhausted: false,
      resetsAt: Date.now() + 10_800_000,
      onSelect: overrides?.top ?? vi.fn()
    }
  ]
}

function makeModels(overrides?: Partial<Record<string, () => void>>): QuotaSwitchModelItem[] {
  return [
    {
      id: 'openai:gpt-5.4',
      modelId: 'gpt-5.4',
      label: 'GPT-5.4',
      providerKey: 'openai',
      providerName: 'OpenAI / Codex',
      brand: 'openai',
      quotaPercent: 82,
      quotaStatusLabel: '82%',
      onSelect: overrides?.gpt ?? vi.fn()
    },
    {
      id: 'anthropic:claude-sonnet-4-6',
      modelId: 'claude-sonnet-4-6',
      label: 'Claude Sonnet 4.6',
      providerKey: 'anthropic',
      providerName: 'Claude',
      brand: 'anthropic',
      quotaPercent: 45,
      quotaStatusLabel: '45%',
      onSelect: overrides?.claude ?? vi.fn()
    },
    {
      id: 'deepseek:deepseek-r1',
      modelId: 'deepseek-r1',
      label: 'DeepSeek-R1',
      providerKey: 'deepseek',
      providerName: 'DeepSeek',
      brand: 'deepseek',
      quotaPercent: null,
      quotaStatusLabel: '可用',
      onSelect: overrides?.deepseek ?? vi.fn()
    },
    {
      id: 'google:gemini-2.5-pro',
      modelId: 'gemini-2.5-pro',
      label: 'Gemini 2.5 Pro',
      providerKey: 'google',
      providerName: 'Google / Antigravity',
      brand: 'google',
      quotaPercent: 91,
      quotaStatusLabel: '91%',
      onSelect: overrides?.gemini ?? vi.fn()
    }
  ]
}

function PopoverHarness({
  initialTab = 'accounts',
  accounts,
  models,
  onRetry,
  onRefreshQuota,
  onAddAccount
}: {
  initialTab?: QuotaSwitchTab
  accounts?: QuotaSwitchAccountItem[]
  models?: QuotaSwitchModelItem[]
  onRetry?: () => void
  onRefreshQuota?: () => Promise<void> | void
  onAddAccount?: () => void
}): React.JSX.Element {
  const [open, setOpen] = useState(true)
  const [tab, setTab] = useState<QuotaSwitchTab>(initialTab)
  return (
    <div>
      <span data-testid="popover-state">{open ? 'open' : 'closed'}</span>
      <NativeChatQuotaSwitchPopover
        open={open}
        onOpenChange={setOpen}
        activeTab={tab}
        onTabChange={setTab}
        anchor={<button type="button">anchor</button>}
        accounts={accounts}
        models={models}
        onRetry={onRetry}
        onRefreshQuota={onRefreshQuota}
        onAddAccount={onAddAccount}
      />
    </div>
  )
}

describe('NativeChatQuotaSwitchPopover', () => {
  it('opens on accounts or models tab from NativeChatProviderFailureRow', async () => {
    const accounts = makeAccounts()
    const models = makeModels()
    const retry = vi.fn()
    function Scope() {
      const value = useMemo(
        () => ({
          retry,
          quotaSwitch: { accounts, models }
        }),
        []
      )
      const block: NativeChatTextBlock = {
        type: 'text',
        tone: 'error',
        text: "Codex couldn't finish this response.",
        failure: {
          kind: 'providerResponseFailed',
          detail: { audience: 'person', text: 'API Error: 403 Insufficient user quota' }
        }
      }
      return (
        <NativeChatFailureActionsContext.Provider value={value}>
          <NativeChatNoticeRow agentName="Codex" block={block} />
        </NativeChatFailureActionsContext.Provider>
      )
    }

    render(<Scope />)
    fireEvent.click(screen.getByRole('button', { name: '切换账号' }))
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: '切换账号' }).getAttribute('aria-selected')).toBe(
        'true'
      )
      expect(screen.getByText('Work Plus')).toBeTruthy()
    })

    fireEvent.click(screen.getByRole('button', { name: '关闭' }))
    fireEvent.click(screen.getByRole('button', { name: '换模型' }))
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: '换其他模型' }).getAttribute('aria-selected')).toBe(
        'true'
      )
      expect(screen.getByText('DeepSeek-R1')).toBeTruthy()
    })
  })

  it('sorts accounts by remaining quota desc, recommends highest, and disables exhausted ones', () => {
    const accounts = makeAccounts()
    render(<PopoverHarness accounts={accounts} models={makeModels()} />)

    const options = screen.getAllByRole('option')
    expect(options.map((el) => el.getAttribute('data-quota-account-id'))).toEqual([
      'acc-top',
      'acc-mid',
      'acc-exhausted'
    ])

    // Highest remaining account is recommended and selected by default.
    expect(screen.getByText('推荐')).toBeTruthy()
    expect(options[0].getAttribute('aria-selected')).toBe('true')

    // Exhausted account is dimmed, labeled, and disabled.
    expect(screen.getByText('已用尽')).toBeTruthy()
    expect(options[2].getAttribute('aria-disabled')).toBe('true')
    expect((options[2] as HTMLButtonElement).disabled).toBe(true)
    expect(options[2].className).toContain('opacity-55')
  })

  it('supports search filtering, refresh quota, add account, and keyboard navigation', async () => {
    const onTop = vi.fn()
    const onMid = vi.fn()
    const onExhausted = vi.fn()
    const onRetry = vi.fn()
    const onRefreshQuota = vi.fn(async () => {})
    const onAddAccount = vi.fn()
    const accounts = makeAccounts({ top: onTop, mid: onMid, exhausted: onExhausted })

    render(
      <PopoverHarness
        accounts={accounts}
        models={makeModels()}
        onRetry={onRetry}
        onRefreshQuota={onRefreshQuota}
        onAddAccount={onAddAccount}
      />
    )

    // Search filters accounts in real time and shows empty state when no match.
    const searchInput = screen.getByPlaceholderText('搜索账号、模型或供应商...')
    fireEvent.change(searchInput, { target: { value: 'alpha' } })
    expect(screen.queryByText('Work Plus')).toBeNull()
    expect(screen.getByText('Backup Alpha')).toBeTruthy()

    fireEvent.change(searchInput, { target: { value: 'nonexistent' } })
    expect(screen.getByText('没有找到匹配的账号')).toBeTruthy()

    fireEvent.change(searchInput, { target: { value: '' } })

    // Refresh quota triggers callback.
    fireEvent.click(screen.getByRole('button', { name: '刷新额度' }))
    await waitFor(() => expect(onRefreshQuota).toHaveBeenCalledTimes(1))

    // Keyboard ArrowDown skips exhausted account and wraps cleanly; Enter confirms switch + retry.
    const container = document.querySelector('[data-quota-switch-popover]')!
    fireEvent.keyDown(container, { key: 'ArrowDown' })
    const midOption = screen
      .getAllByRole('option')
      .find((el) => el.getAttribute('data-quota-account-id') === 'acc-mid')
    expect(midOption?.getAttribute('aria-selected')).toBe('true')

    // ArrowDown again wraps back to acc-top (skipping acc-exhausted).
    fireEvent.keyDown(container, { key: 'ArrowDown' })
    const topOption = screen
      .getAllByRole('option')
      .find((el) => el.getAttribute('data-quota-account-id') === 'acc-top')
    expect(topOption?.getAttribute('aria-selected')).toBe('true')

    // ArrowUp moves back to acc-mid (skipping acc-exhausted).
    fireEvent.keyDown(container, { key: 'ArrowUp' })
    expect(midOption?.getAttribute('aria-selected')).toBe('true')

    // Pressing Enter switches to acc-mid and auto-retries.
    fireEvent.keyDown(container, { key: 'Enter' })
    await waitFor(() => {
      expect(onMid).toHaveBeenCalledTimes(1)
      expect(onRetry).toHaveBeenCalledTimes(1)
      expect(screen.getByTestId('popover-state').textContent).toBe('closed')
    })
  })

  it('triggers add account and Esc close', () => {
    const onAddAccount = vi.fn()
    render(
      <PopoverHarness accounts={makeAccounts()} models={makeModels()} onAddAccount={onAddAccount} />
    )
    fireEvent.click(screen.getByRole('button', { name: '添加新账号' }))
    expect(onAddAccount).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('popover-state').textContent).toBe('closed')
  })

  it('closes on Escape key', () => {
    render(<PopoverHarness accounts={makeAccounts()} models={makeModels()} />)
    const container = document.querySelector('[data-quota-switch-popover]')!
    fireEvent.keyDown(container, { key: 'Escape' })
    expect(screen.getByTestId('popover-state').textContent).toBe('closed')
  })

  it('groups models by provider with real-time quota badges', () => {
    render(<PopoverHarness initialTab="models" accounts={makeAccounts()} models={makeModels()} />)

    expect(screen.getByText('OpenAI / Codex')).toBeTruthy()
    expect(screen.getByText('Claude')).toBeTruthy()
    expect(screen.getByText('DeepSeek')).toBeTruthy()
    expect(screen.getByText('Google / Antigravity')).toBeTruthy()

    expect(screen.getByText('82%')).toBeTruthy()
    expect(screen.getByText('45%')).toBeTruthy()
    expect(screen.getByText('可用')).toBeTruthy()
    expect(screen.getByText('91%')).toBeTruthy()
  })

  it('auto-retries by default on Switch & continue, and skips retry when unchecked', async () => {
    const onTop = vi.fn()
    const onRetry = vi.fn()
    const accounts = makeAccounts({ top: onTop })

    const { unmount } = render(
      <PopoverHarness accounts={accounts} models={makeModels()} onRetry={onRetry} />
    )

    const checkbox = screen.getByRole('checkbox', { name: '切换后自动重试上一条' })
    expect(checkbox.getAttribute('data-state')).toBe('checked')

    fireEvent.click(screen.getByRole('button', { name: '切换并继续' }))
    await waitFor(() => {
      expect(onTop).toHaveBeenCalledTimes(1)
      expect(onRetry).toHaveBeenCalledTimes(1)
      expect(screen.getByTestId('popover-state').textContent).toBe('closed')
    })

    unmount()

    const onMid = vi.fn()
    const onRetry2 = vi.fn()
    render(
      <PopoverHarness
        accounts={makeAccounts({ mid: onMid })}
        models={makeModels()}
        onRetry={onRetry2}
      />
    )

    const checkbox2 = screen.getByRole('checkbox', { name: '切换后自动重试上一条' })
    fireEvent.click(checkbox2)
    expect(checkbox2.getAttribute('data-state')).toBe('unchecked')

    const midOption = screen
      .getAllByRole('option')
      .find((el) => el.getAttribute('data-quota-account-id') === 'acc-mid')!
    fireEvent.click(midOption)
    fireEvent.click(screen.getByRole('button', { name: '切换并继续' }))

    await waitFor(() => {
      expect(onMid).toHaveBeenCalledTimes(1)
      expect(onRetry2).not.toHaveBeenCalled()
      expect(screen.getByTestId('popover-state').textContent).toBe('closed')
    })
  })

  it('forwards remote environment target when switching accounts from store', async () => {
    const selectCodexSpy = vi
      .spyOn(accountSelection, 'selectCodexProviderAccount')
      .mockResolvedValue({ accounts: [], activeAccountId: 'acc-remote-1' })
    const prevState = useAppStore.getState()
    useAppStore.setState({
      settings: {
        ...(prevState.settings ?? ({} as NonNullable<typeof prevState.settings>)),
        codexManagedAccounts: [
          {
            id: 'acc-remote-1',
            email: 'remote@example.com',
            managedHomePath: '/tmp/codex-remote-1',
            createdAt: 1,
            updatedAt: 1,
            lastAuthenticatedAt: 1
          }
        ],
        activeCodexManagedAccountId: null
      } as NonNullable<typeof prevState.settings>,
      rateLimits: createEmptyRateLimitState(),
      runtimeEnvironments: []
    })

    const remoteTarget = { kind: 'environment', environmentId: 'env-remote-1' } as const
    const onRetry = vi.fn()
    function RemoteScope() {
      const [open, setOpen] = useState(true)
      const [tab, setTab] = useState<QuotaSwitchTab>('accounts')
      const value = useMemo(
        () => ({
          retry: onRetry,
          quotaSwitch: { agent: 'codex', target: remoteTarget }
        }),
        []
      )
      return (
        <NativeChatFailureActionsContext.Provider value={value}>
          <NativeChatQuotaSwitchPopover
            open={open}
            onOpenChange={setOpen}
            activeTab={tab}
            onTabChange={setTab}
            anchor={<button type="button">anchor</button>}
          />
        </NativeChatFailureActionsContext.Provider>
      )
    }

    try {
      render(<RemoteScope />)
      fireEvent.click(screen.getByRole('button', { name: '切换并继续' }))
      await waitFor(() => {
        expect(selectCodexSpy).toHaveBeenCalledWith(remoteTarget, {
          accountId: 'acc-remote-1',
          runtime: 'host',
          wslDistro: null
        })
        expect(onRetry).toHaveBeenCalledTimes(1)
      })
    } finally {
      useAppStore.setState({
        settings: prevState.settings,
        rateLimits: prevState.rateLimits,
        runtimeEnvironments: prevState.runtimeEnvironments
      })
    }
  })

  it('disables exhausted models in buildStoreQuotaSwitchModels and keeps popover open on switch failure', async () => {
    const rateLimits = createEmptyRateLimitState({
      claude: {
        provider: 'claude',
        session: { usedPercent: 100, windowMinutes: 300, resetsAt: null, resetDescription: null },
        weekly: null,
        updatedAt: Date.now(),
        error: null,
        status: 'ok'
      }
    })
    const builtModels = buildStoreQuotaSwitchModels({
      modelChoices: [
        { value: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6' },
        { value: 'deepseek-r1', label: 'DeepSeek-R1' }
      ],
      rateLimits,
      t: ((_k: string, d?: string) => d ?? _k) as never
    })
    expect(builtModels[0]?.disabled).toBe(true)
    expect(builtModels[1]?.disabled).toBe(false)

    const failingSelect = vi.fn(async () => {
      throw new Error('network error')
    })
    const onRetry = vi.fn()
    render(
      <PopoverHarness
        accounts={makeAccounts({ top: failingSelect })}
        models={builtModels}
        onRetry={onRetry}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: '切换并继续' }))
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('暂时无法完成切换')
    })
    expect(onRetry).not.toHaveBeenCalled()
    expect(screen.getByTestId('popover-state').textContent).toBe('open')
    expect((screen.getByRole('button', { name: '切换并继续' }) as HTMLButtonElement).disabled).toBe(
      false
    )
  })
})
