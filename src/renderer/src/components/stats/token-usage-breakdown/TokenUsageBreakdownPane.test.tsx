// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest'
import type { UsageLogEntry } from '../../../../../shared/agent-usage/analytics/usage-log-types'
import { localUsageDayKey } from '../../../../../shared/agent-usage/analytics/usage-billing-time-window'
import { TokenUsageBreakdownPane } from './TokenUsageBreakdownPane'

vi.mock('@/i18n/use-translate', () => ({
  useTranslate: () => (key: string, fallback: string, options?: Record<string, unknown>) => {
    if (typeof fallback !== 'string') {
      return key
    }
    return fallback.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(options?.[name] ?? ''))
  },
  useIntlLocale: () => 'en-US'
}))

vi.mock('@/runtime/provider-accounts/sign-in/runtime-antigravity-accounts-client', () => ({
  callAntigravityAccounts: vi.fn(async () => ({
    currentAccount: { email: 'linb95670@gmail.com' }
  }))
}))

const TODAY = new Date(2026, 11, 21, 15, 0, 0)
const TODAY_AT_NOON = new Date(
  TODAY.getFullYear(),
  TODAY.getMonth(),
  TODAY.getDate(),
  12,
  0,
  0
).toISOString()

const ENTRIES: Partial<
  Record<'claude' | 'codex' | 'opencode' | 'muse' | 'antigravity', UsageLogEntry[]>
> = {
  codex: [
    {
      id: 'codex-1',
      provider: 'codex',
      sessionId: 'session-codex',
      timestamp: TODAY_AT_NOON,
      model: 'gpt-6',
      account: 'system',
      inputTokens: 1000,
      outputTokens: 500,
      cachedInputTokens: 2000,
      cacheWriteTokens: 0,
      totalTokens: 3500,
      costUsd: null
    }
  ],
  claude: [
    {
      id: 'kernex-1',
      provider: 'claude',
      sessionId: 'session-kernex',
      timestamp: TODAY_AT_NOON,
      model: 'deepseek-chat',
      source: 'Kernex DeepSeek API',
      inputTokens: 4000,
      outputTokens: 1000,
      cachedInputTokens: 1000,
      cacheWriteTokens: 0,
      totalTokens: 6000,
      costUsd: 1.5
    }
  ]
}

function installApi(data = ENTRIES) {
  const api = {
    claudeUsage: { getUsageLog: vi.fn(async () => data.claude ?? []) },
    codexUsage: { getUsageLog: vi.fn(async () => data.codex ?? []) },
    openCodeUsage: { getUsageLog: vi.fn(async () => data.opencode ?? []) },
    museUsage: { getUsageLog: vi.fn(async () => data.muse ?? []) },
    antigravityUsage: { getUsageLog: vi.fn(async () => data.antigravity ?? []) },
    ccSwitch: {
      list: vi.fn(async (app: string) =>
        app === 'claude'
          ? [
              {
                id: 'ccs-kernex',
                name: 'Kernex DeepSeek API',
                authentication: 'api',
                current: true,
                models: []
              }
            ]
          : []
      ),
      accounts: vi.fn(async (app: string) =>
        app === 'codex'
          ? [
              {
                id: 'account:system',
                name: 'system',
                authentication: 'official',
                subscription: true,
                current: true,
                models: []
              }
            ]
          : []
      )
    }
  }
  vi.stubGlobal('api', api)
  return api
}

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(TODAY)
  Element.prototype.hasPointerCapture = () => false
  Element.prototype.setPointerCapture = () => {}
  Element.prototype.releasePointerCapture = () => {}
  Element.prototype.scrollIntoView = () => {}
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
afterAll(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it('renders subscription and API rows with summary aggregation', async () => {
  installApi()
  const ui = render(<TokenUsageBreakdownPane providers={['codex', 'claude']} />)
  await waitFor(() => expect(ui.getByRole('region', { name: 'Provider breakdown' })).toBeTruthy())
  const breakdown = ui.getByRole('region', { name: 'Provider breakdown' })
  expect(within(breakdown).getByText('Codex Plus membership')).toBeTruthy()
  expect(within(breakdown).getByText('Kernex DeepSeek API')).toBeTruthy()
  expect(within(breakdown).getByText('Subscription · system')).toBeTruthy()
  expect(within(breakdown).getByText('$1.50')).toBeTruthy()
  expect(within(breakdown).getByText('3.50K')).toBeTruthy()
  expect(within(breakdown).getByText('6K')).toBeTruthy()
  expect(ui.getAllByText('9.50K').length).toBeGreaterThan(0)
  expect(within(breakdown).getByText('Subscription accounts')).toBeTruthy()
  expect(within(breakdown).getByText('API channels (API Key / relay)')).toBeTruthy()
  expect(ui.getByText('Recent consumption')).toBeTruthy()
  expect(ui.getByText('gpt-6')).toBeTruthy()
  expect(ui.getByText('deepseek-chat')).toBeTruthy()
})

it('filters by billing source and custom date range, then resets', async () => {
  installApi()
  const ui = render(<TokenUsageBreakdownPane providers={['codex', 'claude']} />)
  await waitFor(() => expect(ui.getByRole('region', { name: 'Provider breakdown' })).toBeTruthy())
  const breakdown = ui.getByRole('region', { name: 'Provider breakdown' })

  fireEvent.click(ui.getByRole('radio', { name: 'Subscriptions' }))
  await waitFor(() => expect(within(breakdown).queryByText('Kernex DeepSeek API')).toBeNull())
  expect(within(breakdown).getByText('Codex Plus membership')).toBeTruthy()
  expect(within(breakdown).queryByText('$1.50')).toBeNull()

  fireEvent.click(ui.getByRole('radio', { name: 'API channels' }))
  await waitFor(() => expect(within(breakdown).getByText('Kernex DeepSeek API')).toBeTruthy())
  expect(within(breakdown).queryByText('Codex Plus membership')).toBeNull()

  fireEvent.click(ui.getByRole('radio', { name: 'All sources' }))
  fireEvent.click(ui.getByRole('radio', { name: 'Custom' }))
  await waitFor(() => expect(ui.getByLabelText('Start date')).toBeTruthy())
  const tomorrow = new Date(TODAY.getFullYear(), TODAY.getMonth(), TODAY.getDate() + 1)
  const tomorrowKey = localUsageDayKey(tomorrow)
  fireEvent.change(ui.getByLabelText('Start date'), { target: { value: tomorrowKey } })
  fireEvent.change(ui.getByLabelText('End date'), { target: { value: tomorrowKey } })
  await waitFor(() => expect(ui.getByText('No consumption records')).toBeTruthy())
  expect(ui.getByRole('button', { name: 'Reset filters' })).toBeTruthy()

  fireEvent.click(ui.getByRole('button', { name: 'Reset filters' }))
  await waitFor(() => expect(ui.getByRole('region', { name: 'Provider breakdown' })).toBeTruthy())
  expect(
    within(ui.getByRole('region', { name: 'Provider breakdown' })).getByText(
      'Codex Plus membership'
    )
  ).toBeTruthy()
  expect(
    within(ui.getByRole('region', { name: 'Provider breakdown' })).getByText('Kernex DeepSeek API')
  ).toBeTruthy()
})

it('filters by a single provider row', async () => {
  installApi()
  const ui = render(<TokenUsageBreakdownPane providers={['codex', 'claude']} />)
  await waitFor(() => expect(ui.getByRole('region', { name: 'Provider breakdown' })).toBeTruthy())
  const breakdown = ui.getByRole('region', { name: 'Provider breakdown' })
  const trigger = ui.getByRole('combobox', { name: 'Provider' })
  fireEvent.keyDown(trigger, { key: 'ArrowDown' })
  const option = await waitFor(() => screen.getByRole('option', { name: 'Kernex DeepSeek API' }))
  fireEvent.click(option)
  await waitFor(() => expect(within(breakdown).queryByText('Codex Plus membership')).toBeNull())
  expect(within(breakdown).getByText('Kernex DeepSeek API')).toBeTruthy()
})

it('shows an empty state when no usage records are available', async () => {
  installApi({})
  const ui = render(<TokenUsageBreakdownPane providers={['codex', 'claude']} />)
  await waitFor(() => expect(ui.getByText('No consumption records')).toBeTruthy())
  expect(
    ui.getByText('Adjust the time range, billing source, or provider to see records.')
  ).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Reset filters' })).toBeTruthy()
})
