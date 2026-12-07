import { isAbsolute } from 'node:path'
import type { Store } from '../../persistence/loading-store/store'
import type { RateLimitService } from '../../rate-limits/service/rate-limit-service'
import { resolveHostStructuredAgentLaunchEnvironment } from '../../runtime/agent-session/launch/structured-agent-launch-support'
import { acpHostBackendInput } from '../../acp/launch/acp-launch-command'
import { ANTIGRAVITY_LAUNCH_SPEC } from '../../antigravity/antigravity-acp-launch-spec'
import { agyCredentialPresence } from '../../antigravity/agy-credential-presence'
import { getAntigravityAccountService } from '../../antigravity/native-account-host'
import { AntigravityUsageCredentialStoreLockedError } from '../../rate-limits/providers/antigravity/antigravity-usage-failure'
import { fetchSavedAntigravityAccountUsage } from '../../rate-limits/providers/antigravity/antigravity-saved-account-usage'
import { getProfileUserDataPath } from '../../tavro-profiles/profile-storage-paths'

export function configureAntigravityUsage(store: Store, rateLimits: RateLimitService): void {
  rateLimits.setAntigravityUsageEnabledResolver(() =>
    store.getUI().statusBarItems.includes('antigravity')
  )
  const resolveLaunch = async (signal: AbortSignal) => {
    const settings = store.getSettings()
    const env = await resolveHostStructuredAgentLaunchEnvironment('antigravity', settings)
    signal.throwIfAborted()
    const input = await acpHostBackendInput(
      ANTIGRAVITY_LAUNCH_SPEC,
      env,
      getProfileUserDataPath(),
      settings
    )
    signal.throwIfAborted()
    return {
      command: input && isAbsolute(input.command) ? input.command : null,
      env: input?.env ?? env,
      envToDelete: input?.envToDelete,
      homePath: input?.homePath ?? null
    }
  }
  rateLimits.setAntigravityUsageLaunchResolver(async (signal) => {
    const launch = await resolveLaunch(signal)
    const presence = launch.homePath ? await agyCredentialPresence(launch.homePath) : 'absent'
    signal.throwIfAborted()
    if (presence === 'locked') {
      throw new AntigravityUsageCredentialStoreLockedError()
    }
    const state = await (await getAntigravityAccountService({ runtime: 'host' })).listAccounts()
    signal.throwIfAborted()
    return {
      ...launch,
      authConfigured: presence === 'present',
      accountId: state.activeAccountId ?? launch.homePath
    }
  })
  rateLimits.setAntigravityUsageAccountsResolver(async (signal) => {
    const service = await getAntigravityAccountService({ runtime: 'host' })
    const state = await service.listAccounts()
    signal.throwIfAborted()
    let launch: ReturnType<typeof resolveLaunch> | undefined
    return {
      activeAccountId: state.activeAccountId,
      accounts: state.accounts.map(({ id }) => ({
        id,
        readUsage: async (readSignal: AbortSignal) => {
          launch ??= resolveLaunch(readSignal)
          return fetchSavedAntigravityAccountUsage(service, id, {
            launch: { ...(await launch), authConfigured: true },
            signal: readSignal
          })
        }
      }))
    }
  })
}
