import { defineFixture } from '@/component-fixtures/component-fixture'
import { setRendererUiLanguage } from '@/i18n/i18n'
import type { AntigravityAccountState } from '../../../../shared/agent-accounts/antigravity/antigravity-account-types'
import type { ProviderRateLimits } from '../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { AntigravityAgyAccountRows } from '../settings/accounts/providers/AntigravityAgyAccountRows'
import { NativeChatModelSourceList } from '../native-chat/session/options/controls/NativeChatModelSourceList'
import { buildAntigravityProviders } from '../native-chat/session/options/controls/use-antigravity-provider-sources'
import { ProviderQuotaPopoverCard } from '../status-bar/usage/ProviderQuotaPopoverCard'
import { ProviderQuotaRingRailView } from '../status-bar/usage/ProviderQuotaRingRail'
import { buildProviderQuotaAccountEntries } from '../status-bar/usage/provider-quota-ring-accounts'

// The verification runner serves local synthetic artwork at these URLs; no Google account is used.
const state: AntigravityAccountState = {
  accounts: [
    {
      id: 'work',
      email: 'work@example.com',
      subject: 'work',
      avatarUrl: 'https://lh3.googleusercontent.com/tavro-fixture/photo',
      authMethod: 'consumer',
      createdAt: 0,
      updatedAt: 0
    },
    {
      id: 'personal',
      email: 'personal@example.com',
      subject: 'personal',
      avatarUrl: 'https://lh3.googleusercontent.com/tavro-fixture/broken',
      authMethod: 'consumer',
      createdAt: 0,
      updatedAt: 0
    },
    {
      id: 'legacy',
      email: 'legacy@example.com',
      subject: 'legacy',
      authMethod: 'consumer',
      createdAt: 0,
      updatedAt: 0
    }
  ],
  activeAccountId: 'work',
  selectedAccountId: 'work',
  currentAccount: {
    email: 'work@example.com',
    subject: 'work',
    authMethod: 'consumer',
    identityKnown: true
  }
}
const usage: ProviderRateLimits = {
  provider: 'antigravity',
  status: 'ok',
  session: { usedPercent: 25, windowMinutes: 300, resetsAt: null, resetDescription: null },
  weekly: null,
  updatedAt: 0,
  error: null
}
const accounts = buildProviderQuotaAccountEntries({
  provider: usage,
  rateLimits: null,
  settings: null,
  antigravityAccounts: state,
  systemDefaultLabel: 'Default'
})

export const settings = defineFixture({
  width: 640,
  setup: () => setRendererUiLanguage('zh'),
  render: () => (
    <div className="bg-background px-5">
      <AntigravityAgyAccountRows
        state={state}
        error={null}
        busy={false}
        windowsHost={false}
        run={() => {}}
      />
    </div>
  )
})

export const sources = defineFixture({
  width: 400,
  setup: () => setRendererUiLanguage('zh'),
  render: () => (
    <div className="bg-popover p-3">
      <NativeChatModelSourceList
        heading="Gemini · Antigravity"
        app="antigravity"
        providers={buildAntigravityProviders(state).providers}
        selectedId="antigravity-account:work"
        currentId="antigravity-account:work"
        disabled={false}
        onChoose={() => {}}
      />
    </div>
  )
})

export const quota = defineFixture({
  width: 410,
  setup: () => setRendererUiLanguage('zh'),
  render: () => (
    <div className="flex items-start gap-2 bg-background p-3">
      <ProviderQuotaRingRailView
        providers={[usage]}
        accountsByProvider={{ antigravity: accounts }}
      />
      <div className="w-[336px] shrink-0 rounded-xl border border-border bg-popover">
        <ProviderQuotaPopoverCard provider={usage} accounts={accounts} isRefreshing={false} />
      </div>
    </div>
  )
})

function quotaHoverFixture(orientation: 'vertical' | 'horizontal') {
  const codexUsage: ProviderRateLimits = { ...usage, provider: 'codex' }
  return defineFixture({
    width: 540,
    setup: () => setRendererUiLanguage('zh'),
    render: () => (
      <div className="flex h-[480px] items-end bg-background p-8">
        <ProviderQuotaRingRailView
          orientation={orientation}
          providers={[usage, codexUsage]}
          accountsByProvider={{
            antigravity: accounts,
            codex: [
              {
                id: 'codex-work',
                label: 'work@example.com',
                avatarUrl: state.accounts[0]!.avatarUrl,
                isActive: true,
                rateLimits: codexUsage
              }
            ]
          }}
        />
      </div>
    )
  })
}

export const quotaHover = quotaHoverFixture('vertical')
export const quotaHoverHorizontal = quotaHoverFixture('horizontal')
