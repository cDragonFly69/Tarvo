import {
  buildUsageBillingContext,
  type UsageBillingContext,
  type UsageBillingProviderSourceInput
} from '../../../../../shared/agent-usage/analytics/usage-billing-classification'
import type { CcSwitchApp, CcSwitchProvider } from '../../../../../shared/cc-switch/cc-switch-types'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { callAntigravityAccounts } from '@/runtime/provider-accounts/sign-in/runtime-antigravity-accounts-client'

const CC_SWITCH_APPS: readonly CcSwitchApp[] = ['claude', 'codex', 'antigravity']

export async function loadUsageBillingContext(
  host: RuntimeClientTarget
): Promise<UsageBillingContext> {
  const ccSwitch = host.kind === 'local' ? window.api?.ccSwitch : undefined
  const [ccResults, antigravityResults] = await Promise.all([
    Promise.allSettled(
      CC_SWITCH_APPS.map(async (app) => {
        const providers: CcSwitchProvider[] = []
        if (ccSwitch) {
          const [list, accounts] = await Promise.allSettled([
            ccSwitch.list(app),
            ccSwitch.accounts(app)
          ])
          if (list.status === 'fulfilled' && Array.isArray(list.value)) {
            providers.push(...list.value)
          }
          if (accounts.status === 'fulfilled' && Array.isArray(accounts.value)) {
            providers.push(...accounts.value)
          }
        }
        return { app, providers }
      })
    ),
    Promise.allSettled([callAntigravityAccounts(host, { runtime: 'host' }, 'List')])
  ])
  const antigravityState =
    antigravityResults[0]?.status === 'fulfilled' ? antigravityResults[0].value : null
  const antigravityAccount = antigravityState?.currentAccount?.email?.trim() || null
  const inputs: UsageBillingProviderSourceInput[] = ccResults.flatMap((result) => {
    if (result.status !== 'fulfilled') {
      return []
    }
    const { app, providers } = result.value
    return [
      {
        app,
        providers,
        ...(app === 'antigravity' && antigravityAccount
          ? { currentAccount: antigravityAccount }
          : {})
      }
    ]
  })
  return buildUsageBillingContext(inputs)
}
