import { defineFixture } from '../../component-fixtures/component-fixture'
import { getDefaultSettings } from '../../../../shared/tavro-profiles/constants'
import type { UsageLogEntry } from '../../../../shared/agent-usage/analytics/usage-log-types'
import { UsageLogPane } from './UsageLogPane'
import { installUsageLogAccountFixtures } from './usage-log-account.fixture-support'

const codex: UsageLogEntry = {
  id: 'synthetic-codex-1',
  provider: 'codex',
  sessionId: 'synthetic-codex-session',
  timestamp: '2026-12-03T10:00:00Z',
  model: 'gpt-6.1-sol',
  inputTokens: 2000,
  outputTokens: 800,
  cachedInputTokens: 6000,
  cacheWriteTokens: 0,
  totalTokens: 8800,
  costUsd: null
}
const agy: UsageLogEntry = {
  id: 'synthetic-agy-1',
  provider: 'antigravity',
  sessionId: 'synthetic-agy-session',
  timestamp: '2026-12-03T10:01:00Z',
  model: 'gemini-3-pro',
  inputTokens: null,
  outputTokens: null,
  cachedInputTokens: null,
  cacheWriteTokens: null,
  totalTokens: null,
  costUsd: null
}

function fixture(mode: 'mixed' | 'update' | 'failure') {
  return defineFixture({
    width: 1120,
    store: { settings: { ...getDefaultSettings('/fixture'), uiLanguage: 'zh' } },
    setup: () => {
      installUsageLogAccountFixtures()
      let reads = 0
      Reflect.set(window.api.codexUsage, 'getUsageLog', async () => [codex])
      Reflect.set(window.api.antigravityUsage, 'getUsageLog', async () => {
        reads += 1
        if (mode === 'failure') {
          throw new Error('Synthetic read failure')
        }
        return mode === 'update' && reads > 1
          ? [
              agy,
              {
                ...agy,
                id: 'synthetic-agy-2',
                timestamp: '2026-12-03T10:02:00Z',
                inputTokens: 50,
                outputTokens: 10,
                totalTokens: 60
              }
            ]
          : [agy]
      })
    },
    render: () => (
      <div className="bg-background p-5 text-foreground">
        <UsageLogPane providers={['codex', 'antigravity']} />
      </div>
    )
  })
}

export const mixed = fixture('mixed')
export const updating = fixture('update')
export const failure = fixture('failure')
