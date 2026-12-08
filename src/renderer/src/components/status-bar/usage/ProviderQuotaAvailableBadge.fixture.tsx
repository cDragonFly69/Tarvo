import { defineFixture } from '@/component-fixtures/component-fixture'
import { setRendererUiLanguage } from '@/i18n/i18n'
import { ProviderQuotaPopoverCard } from './ProviderQuotaPopoverCard'
import { ProviderQuotaRingRailView } from './ProviderQuotaRingRail'
import type { ProviderQuotaAccountEntry } from './provider-quota-ring-accounts'
import { sampleQuotaProviders } from './provider-quota-ring-fixture-data'

export const railAvailableAccountBadges = defineFixture({
  width: 520,
  setup: () => setRendererUiLanguage('zh'),
  render: () => {
    const codexPool: ProviderQuotaAccountEntry[] = [
      {
        id: 'cx-active',
        label: 'dragonfly@main.com',
        isActive: true,
        rateLimits: sampleQuotaProviders[0]!
      },
      {
        id: 'cx-backup-ok',
        label: 'backup-a@team.com',
        isActive: false,
        canSwitch: true,
        rateLimits: {
          ...sampleQuotaProviders[0]!,
          session: { ...sampleQuotaProviders[0]!.session!, usedPercent: 18 },
          weekly: { ...sampleQuotaProviders[0]!.weekly!, usedPercent: 22 }
        }
      },
      {
        id: 'cx-depleted',
        label: 'exhausted@plus.com',
        isActive: false,
        canSwitch: true,
        rateLimits: {
          ...sampleQuotaProviders[0]!,
          session: { ...sampleQuotaProviders[0]!.session!, usedPercent: 100 }
        }
      }
    ]
    const claudePool: ProviderQuotaAccountEntry[] = [
      {
        id: 'cl-active',
        label: 'claude-main@work.com',
        isActive: true,
        rateLimits: {
          ...sampleQuotaProviders[1]!,
          session: { ...sampleQuotaProviders[1]!.session!, usedPercent: 94 }
        }
      },
      {
        id: 'cl-backup-healthy',
        label: 'claude-spare@work.com',
        isActive: false,
        canSwitch: true,
        rateLimits: {
          ...sampleQuotaProviders[1]!,
          session: { ...sampleQuotaProviders[1]!.session!, usedPercent: 12 },
          weekly: { ...sampleQuotaProviders[1]!.weekly!, usedPercent: 15 }
        }
      },
      {
        id: 'cl-failed',
        label: 'claude-expired@work.com',
        isActive: false,
        canSwitch: true,
        rateLimits: {
          provider: 'claude',
          status: 'error',
          session: null,
          weekly: null,
          updatedAt: 0,
          error: 'Authentication expired'
        }
      }
    ]
    const antigravityPool: ProviderQuotaAccountEntry[] = [
      {
        id: 'ag-active',
        label: 'dragonfly54088@gmail.com',
        planType: 'Google AI Pro',
        isActive: true,
        rateLimits: sampleQuotaProviders[2]!
      },
      {
        id: 'ag-depleted-1',
        label: 'exhausted-1@gmail.com',
        planType: 'Free',
        isActive: false,
        canSwitch: true,
        rateLimits: {
          ...sampleQuotaProviders[2]!,
          buckets: sampleQuotaProviders[2]!.buckets?.map((bucket) => ({
            ...bucket,
            usedPercent: 100
          }))
        }
      },
      {
        id: 'ag-depleted-2',
        label: 'exhausted-2@gmail.com',
        planType: 'Free',
        isActive: false,
        canSwitch: true,
        rateLimits: {
          ...sampleQuotaProviders[2]!,
          buckets: sampleQuotaProviders[2]!.buckets?.map((bucket) => ({
            ...bucket,
            usedPercent: 100
          }))
        }
      }
    ]
    return (
      <div className="flex items-start gap-4 bg-background p-5">
        <div className="flex flex-col items-center gap-2 rounded-lg border border-border bg-worktree-sidebar p-2">
          <ProviderQuotaRingRailView
            providers={sampleQuotaProviders}
            accountsByProvider={{
              codex: codexPool,
              claude: claudePool,
              antigravity: antigravityPool
            }}
            orientation="vertical"
            onRefresh={() => {}}
            onManageProvider={() => {}}
            onSwitchAccount={() => {}}
          />
        </div>
        <div className="w-[368px] overflow-hidden rounded-xl border border-border bg-popover shadow-lg">
          <ProviderQuotaPopoverCard
            provider={codexPool[0]!.rateLimits}
            accounts={codexPool}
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
