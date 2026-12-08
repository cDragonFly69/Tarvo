import { useState } from 'react'
import { defineFixture } from '@/component-fixtures/component-fixture'
import { setRendererUiLanguage } from '@/i18n/i18n'
import { Button } from '@/components/ui/button'
import { getDefaultSettings } from '../../../../../shared/tavro-profiles/constants'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { ProviderQuotaAccountEntry } from './provider-quota-ring-accounts'
import { ProviderQuotaPopoverCard } from './ProviderQuotaPopoverCard'
import { ProviderQuotaRingRailView } from './ProviderQuotaRingRail'
import { quotaFixtureNow, sampleQuotaProviders } from './provider-quota-ring-fixture-data'

const antigravity: ProviderRateLimits = {
  ...sampleQuotaProviders[2]!,
  updatedAt: quotaFixtureNow - 30_000,
  buckets: sampleQuotaProviders[2]!.buckets!.map((bucket, index) => ({
    ...bucket,
    usedPercent: [96, 55, 0, 32][index]!
  }))
}
const accounts: ProviderQuotaAccountEntry[] = [
  {
    id: 'work',
    label: 'work@example.invalid',
    planType: 'Google AI Pro',
    isActive: true,
    canSwitch: true,
    rateLimits: antigravity
  },
  {
    id: 'backup',
    label: 'backup@example.invalid',
    planType: 'Google AI Ultra',
    isActive: false,
    canSwitch: true,
    rateLimits: {
      ...antigravity,
      buckets: antigravity.buckets!.map((bucket) => ({ ...bucket, usedPercent: 8 }))
    }
  },
  {
    id: 'readonly',
    label: 'readonly@example.invalid',
    isActive: false,
    canSwitch: false,
    rateLimits: { ...antigravity, status: 'unavailable', buckets: undefined }
  }
]

function cardFixture(
  limits = antigravity,
  width = 432,
  language: 'zh' | 'en' = 'zh',
  entries = accounts
) {
  return defineFixture({
    width,
    store: { settings: { ...getDefaultSettings('/fixture'), uiLanguage: language } },
    setup: () => setRendererUiLanguage(language),
    render: () => (
      <div className="bg-background p-4">
        <div className="overflow-hidden rounded-xl border border-border bg-popover">
          <ProviderQuotaPopoverCard
            provider={limits}
            accounts={entries}
            isRefreshing={false}
            onRefresh={() => {}}
            onClose={() => {}}
            onSwitchAccount={() => {}}
            onManageProvider={() => {}}
          />
        </div>
      </div>
    )
  })
}

export const overview = cardFixture()
export const narrow = cardFixture(antigravity, 320)
export const english = cardFixture(antigravity, 432, 'en')
export const cachedError = cardFixture(
  antigravity,
  432,
  'zh',
  accounts.map((account) => ({
    ...account,
    rateLimits: {
      ...account.rateLimits,
      status: 'error',
      error: 'Quota service unreachable',
      usageMetadata: { failureKind: 'network' }
    }
  }))
)
export const unknown = cardFixture(antigravity, 432, 'zh', [
  {
    ...accounts[0]!,
    rateLimits: { ...antigravity, buckets: undefined, status: 'fetching', updatedAt: 0 }
  }
])
export const failed = cardFixture(antigravity, 432, 'zh', [
  {
    ...accounts[0]!,
    rateLimits: {
      ...antigravity,
      buckets: undefined,
      status: 'error',
      error: 'Quota service unreachable',
      usageMetadata: { failureKind: 'network' }
    }
  }
])
export const resetUnknown = cardFixture(antigravity, 432, 'zh', [
  {
    ...accounts[0]!,
    rateLimits: {
      ...antigravity,
      buckets: antigravity.buckets!.map((bucket) => ({
        ...bucket,
        resetsAt: null,
        usedPercent: 100
      }))
    }
  }
])
export const singleAccount = cardFixture(sampleQuotaProviders[0]!, 432, 'zh', [
  {
    id: 'codex',
    label: 'personal@example.invalid',
    isActive: true,
    rateLimits: sampleQuotaProviders[0]!
  }
])
export const longAccount = cardFixture(
  antigravity,
  320,
  'zh',
  accounts.map((account) => ({
    ...account,
    label: `${account.id}-with-an-extremely-long-account-name@example.invalid`
  }))
)

function InteractiveRail({ narrow = false }: { narrow?: boolean }) {
  const [entries, setEntries] = useState(accounts)
  const [switchId, setSwitchId] = useState<string | null>(null)
  const [switchCount, setSwitchCount] = useState(0)
  const [refreshCount, setRefreshCount] = useState(0)
  const [manageCount, setManageCount] = useState(0)
  return (
    <div
      data-quota-fixture=""
      data-switch-count={switchCount}
      data-refresh-count={refreshCount}
      data-manage-count={manageCount}
      className="flex h-[820px] flex-col justify-between bg-background p-4"
    >
      <div className="flex flex-wrap gap-2 text-xs">
        <Button
          size="sm"
          variant="outline"
          data-fixture-action="success"
          onClick={() => {
            setEntries((current) =>
              current.map((account) => ({ ...account, isActive: account.id === switchId }))
            )
            setSwitchId(null)
          }}
        >
          确认切换回执
        </Button>
        <Button
          size="sm"
          variant="outline"
          data-fixture-action="failure"
          onClick={() => setSwitchId(null)}
        >
          失败回执
        </Button>
        <Button
          size="sm"
          variant="outline"
          data-fixture-action="remove"
          onClick={() =>
            setEntries((current) => current.filter((account) => account.id !== 'backup'))
          }
        >
          移除备用账号
        </Button>
        <Button
          size="sm"
          variant="outline"
          data-fixture-action="single-pool"
          onClick={() =>
            setEntries((current) =>
              current.map((account) => ({
                ...account,
                rateLimits: {
                  ...account.rateLimits,
                  buckets: account.rateLimits.buckets?.filter((bucket) =>
                    bucket.name.startsWith('Gemini')
                  )
                }
              }))
            )
          }
        >
          更新为单模型池
        </Button>
      </div>
      <div className={narrow ? 'flex justify-center' : ''}>
        <ProviderQuotaRingRailView
          providers={[antigravity]}
          accountsByProvider={{ antigravity: entries }}
          orientation={narrow ? 'horizontal' : 'vertical'}
          isSwitchingAccount={switchId !== null}
          onRefresh={() => setRefreshCount((count) => count + 1)}
          onManageProvider={() => setManageCount((count) => count + 1)}
          onSwitchAccount={(_provider, id) => {
            setSwitchId(id)
            setSwitchCount((count) => count + 1)
          }}
        />
      </div>
    </div>
  )
}

export const interaction = defineFixture({
  width: 720,
  store: { settings: { ...getDefaultSettings('/fixture'), uiLanguage: 'zh' } },
  setup: () => setRendererUiLanguage('zh'),
  render: () => <InteractiveRail />
})
export const narrowInteraction = defineFixture({
  width: 320,
  store: { settings: { ...getDefaultSettings('/fixture'), uiLanguage: 'zh' } },
  setup: () => setRendererUiLanguage('zh'),
  render: () => <InteractiveRail narrow />
})
