import { defineFixture } from '@/component-fixtures/component-fixture'
import { setRendererUiLanguage } from '@/i18n/i18n'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { ProviderQuotaRingRailView } from './ProviderQuotaRingRail'
import { ProviderQuotaPopoverCard } from './ProviderQuotaPopoverCard'
import {
  buildProviderQuotaAccountEntries,
  type ProviderQuotaAccountEntry
} from './provider-quota-ring-accounts'
import { createEmptyRateLimitState } from '../../../../../shared/agent-usage/rate-limits/rate-limit-state-factory'

const now = Date.now()

const sampleProviders: ProviderRateLimits[] = [
  {
    provider: 'codex',
    status: 'ok',
    planType: 'plus',
    session: {
      usedPercent: 66,
      windowMinutes: 300,
      resetsAt: now + 3 * 3600_000,
      resetDescription: null
    },
    weekly: {
      usedPercent: 62,
      windowMinutes: 10080,
      resetsAt: now + 4 * 86400_000,
      resetDescription: null
    },
    updatedAt: now,
    error: null
  },
  {
    provider: 'claude',
    status: 'ok',
    planType: 'max_5x',
    session: {
      usedPercent: 85,
      windowMinutes: 300,
      resetsAt: now + 2 * 3600_000,
      resetDescription: null
    },
    weekly: {
      usedPercent: 40,
      windowMinutes: 10080,
      resetsAt: now + 5 * 86400_000,
      resetDescription: null
    },
    updatedAt: now,
    error: null
  },
  {
    provider: 'antigravity',
    status: 'ok',
    session: null,
    weekly: null,
    buckets: [
      {
        name: 'Gemini Models · 5h',
        usedPercent: 63,
        windowMinutes: 300,
        resetsAt: now + 4 * 3600_000,
        resetDescription: null
      },
      {
        name: 'Gemini Models · weekly',
        usedPercent: 90,
        windowMinutes: 10080,
        resetsAt: now + 3 * 86400_000,
        resetDescription: null
      },
      {
        name: 'Claude and GPT models · 5h',
        usedPercent: 100,
        windowMinutes: 300,
        resetsAt: now + 1 * 3600_000,
        resetDescription: null
      },
      {
        name: 'Claude and GPT models · weekly',
        usedPercent: 100,
        windowMinutes: 10080,
        resetsAt: now + 2 * 86400_000,
        resetDescription: null
      }
    ],
    updatedAt: now,
    error: null
  }
]

export const railVertical = defineFixture({
  width: 240,
  setup: () => setRendererUiLanguage('zh'),
  render: () => (
    <div className="flex justify-start bg-background p-4">
      <div className="flex flex-col items-center gap-2 rounded-lg border border-border bg-worktree-sidebar p-2">
        <ProviderQuotaRingRailView
          providers={sampleProviders}
          orientation="vertical"
          onRefresh={() => {}}
          onManageProvider={() => {}}
        />
      </div>
    </div>
  )
})

function multiAccountQuota(status: 'ok' | 'fetching' | 'error') {
  const active = sampleProviders[2]
  const reading: ProviderRateLimits | null =
    status === 'fetching'
      ? null
      : {
          ...active,
          status,
          buckets:
            status === 'ok'
              ? active.buckets?.map((bucket) => ({ ...bucket, usedPercent: 25 }))
              : undefined,
          error: status === 'error' ? 'Antigravity could not reach its quota service.' : null,
          usageMetadata: status === 'error' ? { failureKind: 'network' } : undefined
        }
  const accounts = buildProviderQuotaAccountEntries({
    provider: active,
    settings: null,
    systemDefaultLabel: 'System Default',
    antigravityAccounts: {
      activeAccountId: 'active',
      selectedAccountId: 'active',
      currentAccount: null,
      accounts: ['active', 'saved'].map((id) => ({
        id,
        email: `${id}@example.invalid`,
        subject: id,
        authMethod: 'consumer',
        createdAt: now,
        updatedAt: now
      }))
    },
    rateLimits: createEmptyRateLimitState({
      antigravity: active,
      inactiveAntigravityAccounts: [
        {
          accountId: 'saved',
          rateLimits: reading,
          updatedAt: reading?.updatedAt ?? 0,
          isFetching: status === 'fetching'
        }
      ]
    })
  })
  return defineFixture({
    width: 480,
    setup: () => setRendererUiLanguage('zh'),
    interact: async (frame) => {
      frame.querySelector<HTMLButtonElement>('[data-provider-quota-ring="antigravity"]')?.focus()
      await new Promise((resolve) => setTimeout(resolve, 200))
    },
    render: () => (
      <div className="flex h-[760px] items-end bg-background p-4">
        <ProviderQuotaRingRailView
          providers={[active]}
          accountsByProvider={{ antigravity: accounts }}
          onRefresh={() => {}}
          onManageProvider={() => {}}
          onSwitchAccount={() => {}}
        />
      </div>
    )
  })
}

export const antigravityAccountsUpdated = multiAccountQuota('ok')
export const antigravityAccountsLoading = multiAccountQuota('fetching')
export const antigravityAccountsFailed = multiAccountQuota('error')

export const multiAccountPopoverCards = defineFixture({
  width: 800,
  setup: () => setRendererUiLanguage('zh'),
  render: () => {
    const antigravityAccounts: ProviderQuotaAccountEntry[] = [
      {
        id: 'ag-1',
        label: 'dragonfly54088@gmail.com',
        planType: 'Google AI Pro',
        isActive: true,
        rateLimits: {
          ...sampleProviders[2]!,
          buckets: [
            {
              name: 'Gemini Models · 5h',
              usedPercent: 27,
              windowMinutes: 300,
              resetsAt: now + 2 * 3600_000 + 14 * 60_000,
              resetDescription: null
            },
            {
              name: 'Gemini Models · weekly',
              usedPercent: 8,
              windowMinutes: 10080,
              resetsAt: now + 4 * 86400_000,
              resetDescription: null
            },
            {
              name: 'Claude and GPT models · 5h',
              usedPercent: 69,
              windowMinutes: 300,
              resetsAt: now + 100 * 60_000,
              resetDescription: null
            },
            {
              name: 'Claude and GPT models · weekly',
              usedPercent: 35,
              windowMinutes: 10080,
              resetsAt: now + 4 * 86400_000,
              resetDescription: null
            }
          ]
        }
      },
      {
        id: 'ag-2',
        label: 'c1762035794@gmail.com',
        planType: 'Google AI Ultra',
        isActive: false,
        canSwitch: true,
        rateLimits: {
          ...sampleProviders[2]!,
          buckets: [
            {
              name: 'Gemini Models · 5h',
              usedPercent: 0,
              windowMinutes: 300,
              resetsAt: now + 5 * 3600_000,
              resetDescription: null
            },
            {
              name: 'Gemini Models · weekly',
              usedPercent: 0,
              windowMinutes: 10080,
              resetsAt: now + 6 * 86400_000,
              resetDescription: null
            },
            {
              name: 'Claude and GPT models · 5h',
              usedPercent: 0,
              windowMinutes: 300,
              resetsAt: now + 5 * 3600_000,
              resetDescription: null
            },
            {
              name: 'Claude and GPT models · weekly',
              usedPercent: 100,
              windowMinutes: 10080,
              resetsAt: now + 3 * 86400_000,
              resetDescription: null
            }
          ]
        }
      },
      {
        id: 'ag-3',
        label: 'work.studio@gmail.com',
        planType: 'Free',
        isActive: false,
        canSwitch: true,
        rateLimits: {
          ...sampleProviders[2]!,
          buckets: [
            {
              name: 'Gemini Models · 5h',
              usedPercent: 12,
              windowMinutes: 300,
              resetsAt: now + 3 * 3600_000,
              resetDescription: null
            },
            {
              name: 'Gemini Models · weekly',
              usedPercent: 12,
              windowMinutes: 10080,
              resetsAt: now + 5 * 86400_000,
              resetDescription: null
            },
            {
              name: 'Claude and GPT models · 5h',
              usedPercent: 0,
              windowMinutes: 300,
              resetsAt: now + 5 * 3600_000,
              resetDescription: null
            },
            {
              name: 'Claude and GPT models · weekly',
              usedPercent: 0,
              windowMinutes: 10080,
              resetsAt: now + 5 * 86400_000,
              resetDescription: null
            }
          ]
        }
      }
    ]
    const codexAccounts: ProviderQuotaAccountEntry[] = [
      {
        id: 'cx-1',
        label: 'dragonfly@main.com',
        isActive: true,
        rateLimits: {
          ...sampleProviders[0]!,
          session: {
            usedPercent: 94,
            windowMinutes: 300,
            resetsAt: now + 38 * 60_000,
            resetDescription: null
          },
          weekly: {
            usedPercent: 82,
            windowMinutes: 10080,
            resetsAt: now + 2 * 86400_000,
            resetDescription: null
          }
        }
      },
      {
        id: 'cx-2',
        label: 'backup-a@team.com',
        isActive: false,
        canSwitch: true,
        rateLimits: {
          ...sampleProviders[0]!,
          planType: 'team',
          session: {
            usedPercent: 0,
            windowMinutes: 300,
            resetsAt: now + 5 * 3600_000,
            resetDescription: null
          },
          weekly: {
            usedPercent: 6,
            windowMinutes: 10080,
            resetsAt: now + 6 * 86400_000,
            resetDescription: null
          }
        }
      },
      {
        id: 'cx-3',
        label: 'backup-b@plus.com',
        isActive: false,
        canSwitch: true,
        rateLimits: {
          ...sampleProviders[0]!,
          session: {
            usedPercent: 85,
            windowMinutes: 300,
            resetsAt: now + 90 * 60_000,
            resetDescription: null
          },
          weekly: {
            usedPercent: 30,
            windowMinutes: 10080,
            resetsAt: now + 4 * 86400_000,
            resetDescription: null
          }
        }
      }
    ]
    return (
      <div className="flex items-start gap-5 bg-background p-5">
        <div className="w-[368px] overflow-hidden rounded-xl border border-border bg-popover shadow-lg">
          <ProviderQuotaPopoverCard
            provider={antigravityAccounts[0]!.rateLimits}
            accounts={antigravityAccounts}
            isRefreshing={false}
            onRefresh={() => {}}
            onManageProvider={() => {}}
            onSwitchAccount={() => {}}
          />
        </div>
        <div className="w-[368px] overflow-hidden rounded-xl border border-border bg-popover shadow-lg">
          <ProviderQuotaPopoverCard
            provider={codexAccounts[0]!.rateLimits}
            accounts={codexAccounts}
            isRefreshing={false}
            onRefresh={() => {}}
            onManageProvider={() => {}}
            onSwitchAccount={() => {}}
          />
        </div>
      </div>
    )
  }
})
