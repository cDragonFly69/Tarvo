import { defineFixture } from '../../../component-fixtures/component-fixture'
import type { UsageLogEntry } from '../../../../../shared/agent-usage/analytics/usage-log-types'
import { TokenUsageBreakdownPane } from './TokenUsageBreakdownPane'

const TODAY = new Date()
const DAYS = 21

function timestamp(daysAgo: number, hour: number, minute = 0): string {
  return new Date(
    TODAY.getFullYear(),
    TODAY.getMonth(),
    TODAY.getDate() - daysAgo,
    hour,
    minute,
    0
  ).toISOString()
}

function dailyEntries(
  idPrefix: string,
  provider: UsageLogEntry['provider'],
  perDay: { input: number; output: number; cached: number; costUsd: number | null },
  extra: Partial<UsageLogEntry> = {}
): UsageLogEntry[] {
  return Array.from({ length: DAYS }, (_, index) => {
    const daysAgo = DAYS - 1 - index
    const hour = daysAgo === 0 ? 14 : 10 + (index % 5)
    const minute =
      daysAgo === 0 ? (idPrefix === 'codex' ? 52 : idPrefix === 'antigravity' ? 38 : 15) : 0
    const wave = 0.62 + ((index * 7 + idPrefix.length * 3) % 6) * 0.13
    const inputTokens = Math.round(perDay.input * wave)
    const outputTokens = Math.round(perDay.output * wave)
    const cachedInputTokens = Math.round(perDay.cached * wave)
    return {
      id: `${idPrefix}-${daysAgo}`,
      provider,
      sessionId: `synthetic-${idPrefix}-${daysAgo}`,
      timestamp: timestamp(daysAgo, hour, minute),
      model: provider === 'codex' ? 'gpt-6' : 'claude-sonnet-4',
      inputTokens,
      outputTokens,
      cachedInputTokens,
      cacheWriteTokens: 0,
      totalTokens: inputTokens + outputTokens + cachedInputTokens,
      costUsd: perDay.costUsd === null ? null : perDay.costUsd * wave,
      ...extra
    }
  })
}

function syntheticEntries(): Record<string, UsageLogEntry[]> {
  const codex = dailyEntries(
    'codex',
    'codex',
    { input: 543_000, output: 100_000, cached: 224_000, costUsd: null },
    { account: 'system' }
  )
  const antigravity = dailyEntries(
    'antigravity',
    'antigravity',
    { input: 362_000, output: 90_000, cached: 81_000, costUsd: null },
    { source: 'antigravity-cli', account: 'linb95670@gmail.com', model: 'gemini-4-neon' }
  )
  const kernex = dailyEntries(
    'kernex',
    'claude',
    { input: 452_000, output: 100_000, cached: 152_000, costUsd: 43.8 / DAYS },
    { source: 'Kernex DeepSeek API', model: 'deepseek-chat' }
  )
  const bitwise = dailyEntries(
    'bitwise',
    'claude',
    { input: 129_000, output: 33_000, cached: 48_000, costUsd: 85.8 / DAYS },
    { source: 'BitwisePlus API', model: 'claude-sonnet-4' }
  )
  return { codex, antigravity, claude: [...kernex, ...bitwise], opencode: [], muse: [] }
}

export const breakdown = defineFixture({
  width: 1280,
  setup: () => {
    const entries = syntheticEntries()
    const getUsageLog = (key: keyof typeof entries) => async () => entries[key]
    Reflect.set(window.api.codexUsage, 'getUsageLog', getUsageLog('codex'))
    Reflect.set(window.api.antigravityUsage, 'getUsageLog', getUsageLog('antigravity'))
    Reflect.set(window.api.claudeUsage, 'getUsageLog', getUsageLog('claude'))
    Reflect.set(window.api.openCodeUsage, 'getUsageLog', getUsageLog('opencode'))
    Reflect.set(window.api.museUsage, 'getUsageLog', getUsageLog('muse'))
    Reflect.set(window.api, 'ccSwitch', {
      list: async (app: string) =>
        app === 'claude'
          ? [
              {
                id: 'ccs-synthetic',
                name: 'Kernex DeepSeek API',
                authentication: 'api',
                current: true,
                models: []
              }
            ]
          : [],
      accounts: async (app: string) =>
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
    })
    const runtimeCall = window.api.runtime.call
    Reflect.set(window.api.runtime, 'call', async (request: Parameters<typeof runtimeCall>[0]) =>
      request.method === 'accounts.antigravityList'
        ? {
            ok: true,
            result: {
              accounts: [],
              activeAccountId: null,
              selectedAccountId: null,
              currentAccount: {
                email: 'linb95670@gmail.com',
                subject: 'synthetic-google-subject',
                authMethod: 'oauth-personal',
                identityKnown: true
              }
            }
          }
        : runtimeCall(request)
    )
  },
  render: () => (
    <div className="bg-background p-6 text-foreground">
      <TokenUsageBreakdownPane providers={['claude', 'codex', 'opencode', 'muse', 'antigravity']} />
    </div>
  )
})
