import {
  supportsSessionAccountUsage,
  type AgentSessionAccountUsage,
  type AgentSessionUsageAccount
} from '../../../../../../shared/agent-session/lifecycle/accounts/agent-session-account-usage'
import type { AgentSessionRecord } from '../../../../../../shared/agent-session/lifecycle/agent-session-record'
import type { GlobalSettings } from '../../../../../../shared/settings/global-settings-types'
import { requireLegacyAgentSessionAccountHome } from '../../../../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import { sessionAccountReading, usageAccountId } from './session-account-reading'
import type {
  ProviderRateLimits,
  RateLimitState
} from '../../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import {
  agentToRateLimitProvider,
  hasExplicitAgentApiKeyEnv,
  isCcSwitchApiKeyRoute
} from '../../../../../../shared/agent-usage/rate-limits/agent-rate-limit-lookup'
import { readNativeCliRoute } from '../../../../../cc-switch/native-cli-route'
import { getProviderDisplayName } from '../../../../../../shared/agent-usage/display/usage-provider-windows'
import { normalizeRuntimePathForComparison } from '../../../../../../shared/file-access/cross-platform-path'
import { buildCodexResetCreditExpectedScope } from '../../../../../../shared/agent-accounts/codex/codex-reset-credit-scope'
import { getManagedAccountDisplayName } from '../../../../../../shared/agent-accounts/managed-account-display-names'
import { getSystemCodexHomePath } from '../../../../../codex/configuration/homes/codex-home-paths'
import { getSelectedCodexAccountIdForTarget } from '../../../../../codex-accounts/account-management/runtime-selection'
import {
  isCodexMethodNotFoundError,
  isCodexAppServerUnsupportedError
} from '../../../../../codex/app-server/codex-app-server-session'
import { CodexUsageApiKeyAuthError } from '../../../../../rate-limits/providers/codex/codex-rpc-rate-limit-mapper'
import { defineMethod } from '../../../core'
import { requireInstalledStructuredHost } from '../creation/structured-agent-session-gate'
import { OptionsParams } from '../../../../../../shared/rpc-contract/structured-agent-session/structured-agent-session-params'
import '../../../../../../shared/rpc-contract/structured-agent-session/structured-agent-session-continue-params'
import '../../../../../../shared/rpc-contract/structured-agent-session/structured-agent-session-rename-params'
import '../../../../../../shared/rpc-contract/structured-agent-session/structured-agent-session-queued-edit-params'

export function sessionAccountUsageOffer(
  record: AgentSessionRecord,
  settings: Partial<
    Pick<
      GlobalSettings,
      | 'codexManagedAccounts'
      | 'activeCodexManagedAccountId'
      | 'activeCodexManagedAccountIdsByRuntime'
      | 'managedAccountDisplayNames'
    >
  >,
  state: RateLimitState | undefined
) {
  const home = normalizeRuntimePathForComparison(
    requireLegacyAgentSessionAccountHome(record.accountHome).path
  )
  // Usage is offered only for native-local chats, so the chat always runs on the host runtime.
  const target = { runtime: 'host' as const, wslDistro: null }
  const account = (settings.codexManagedAccounts ?? []).find(
    (candidate) =>
      (candidate.managedHomeRuntime ?? 'host') === 'host' &&
      normalizeRuntimePathForComparison(candidate.managedHomePath) === home
  )
  const matches =
    account &&
    state &&
    state.codexTarget.runtime === target.runtime &&
    state.codexTarget.wslDistro === target.wslDistro &&
    getSelectedCodexAccountIdForTarget(
      { ...settings, activeCodexManagedAccountId: settings.activeCodexManagedAccountId ?? null },
      target
    ) === account.id
  const scope = matches
    ? buildCodexResetCreditExpectedScope({ target, account, limits: state.codex })
    : null
  const credits = scope ? state?.codex?.rateLimitResetCredits : undefined
  const displayName = account
    ? getManagedAccountDisplayName(settings.managedAccountDisplayNames, 'codex', account.id)
    : undefined
  return {
    account: account
      ? { kind: 'managed' as const, email: account.email, ...(displayName ? { displayName } : {}) }
      : home === normalizeRuntimePathForComparison(getSystemCodexHomePath())
        ? { kind: 'system' as const }
        : null,
    ...(scope && credits
      ? {
          reset: {
            available: credits.availableCount,
            expiresAt: credits.nextExpiresAt,
            expectedScope: scope
          }
        }
      : {})
  }
}

function resolveNonCodexUsageAccount(
  record: AgentSessionRecord,
  settings: Partial<
    Pick<
      GlobalSettings,
      'activeClaudeManagedAccountId' | 'claudeManagedAccounts' | 'managedAccountDisplayNames'
    >
  >,
  reading: ProviderRateLimits | null
): AgentSessionUsageAccount {
  if (record.provider === 'claude') {
    const accountId = usageAccountId(record, settings)
    const managed = accountId
      ? (settings.claudeManagedAccounts ?? []).find((account) => account.id === accountId)
      : undefined
    if (managed) {
      const displayName = getManagedAccountDisplayName(
        settings.managedAccountDisplayNames,
        'claude',
        managed.id
      )
      return {
        kind: 'managed',
        email: managed.email,
        ...(displayName ? { displayName } : {})
      }
    }
    return { kind: 'system' }
  }
  const provenance = reading?.usageMetadata?.authProvenance?.trim()
  if (provenance && !provenance.startsWith('antigravity:') && provenance !== 'system') {
    return { kind: 'shared', email: provenance }
  }
  const routeLabel = record.ccSwitch?.route?.providerId?.trim()
  if (routeLabel) {
    return { kind: 'shared', email: routeLabel }
  }
  return { kind: 'system' }
}

export function isSessionApiKeyPayAsYouGoRoute(
  record: Pick<AgentSessionRecord, 'provider' | 'ccSwitch'>,
  settings?: {
    agentDefaultEnv?: Readonly<
      Record<string, Readonly<Record<string, string | undefined>> | undefined>
    >
  },
  nativeApiRoute?: boolean
): boolean {
  if (record.provider === 'dsh') {
    return true
  }
  if (record.ccSwitch) {
    return isCcSwitchApiKeyRoute(record.ccSwitch)
  }
  if (nativeApiRoute) {
    return true
  }
  return hasExplicitAgentApiKeyEnv(record.provider, settings?.agentDefaultEnv?.[record.provider])
}

export function payAsYouGoAccountUsage(
  record: Pick<AgentSessionRecord, 'provider' | 'ccSwitch'>,
  providerLabel: string,
  routeLabelOverride?: string
): AgentSessionAccountUsage {
  const routeLabel =
    record.ccSwitch?.route?.providerId?.trim() || routeLabelOverride?.trim() || undefined
  const fallbackProvider = agentToRateLimitProvider(record.provider) ?? 'codex'
  return {
    status: 'ok',
    provider: record.provider,
    account: routeLabel ? { kind: 'shared', email: routeLabel } : { kind: 'system' },
    payAsYouGo: {
      providerLabel,
      ...(routeLabel ? { routeLabel } : {})
    },
    rateLimits: {
      provider: fallbackProvider,
      session: null,
      weekly: null,
      updatedAt: Date.now(),
      error: null,
      status: 'ok'
    }
  }
}

export const STRUCTURED_AGENT_SESSION_ACCOUNT_USAGE_METHODS = [
  defineMethod({
    name: 'agentSession.accountUsage',
    permission: 'workspace',
    params: OptionsParams,
    handler: async ({ sessionId }, ctx): Promise<AgentSessionAccountUsage> => {
      const host = await requireInstalledStructuredHost(ctx, sessionId)
      const saved = host.deps.store.getRecord(sessionId)
      if (!saved || !supportsSessionAccountUsage(saved)) {
        return { status: 'failed' }
      }
      const settings = ctx.runtime.requireStore().getSettings()
      if (saved.provider === 'dsh') {
        return payAsYouGoAccountUsage(saved, 'DeepSeek Harness')
      }
      // The account the chat's next turn runs on, which a switch moves it to.
      const accountHome = await host.deps.launchAccountHome?.(saved).catch(() => null)
      const record = accountHome ? { ...saved, accountHome } : saved
      const adapterRead = host.deps.agents.registration(record.provider)?.adapter.readAccountUsage
      if (!adapterRead) {
        const nativeApiRoute =
          record.provider === 'claude' && !record.ccSwitch
            ? await readNativeCliRoute(record, [], settings.agentDefaultEnv?.claude).catch(
                () => undefined
              )
            : undefined
        if (isSessionApiKeyPayAsYouGoRoute(record, settings, Boolean(nativeApiRoute))) {
          return payAsYouGoAccountUsage(
            record,
            getProviderDisplayName(record.provider),
            nativeApiRoute?.providerLabel
          )
        }
        const rateLimitService = ctx.runtime.getUsageRateLimits()
        const rateLimitProvider = agentToRateLimitProvider(record.provider)
        if (!rateLimitProvider) {
          return payAsYouGoAccountUsage(record, getProviderDisplayName(record.provider))
        }
        const state = await rateLimitService?.getState()
        const reading = sessionAccountReading(
          state,
          record.provider,
          usageAccountId(record, settings)
        )
        if (reading && reading.status !== 'unavailable') {
          return {
            status: 'ok',
            provider: record.provider,
            account: resolveNonCodexUsageAccount(record, settings, reading),
            rateLimits: reading
          }
        }
        // Preserve Claude P0 anti-ban: do not fire an OAuth poll when disabled; show friendly state or cached data.
        if (record.provider === 'claude') {
          return {
            status: 'ok',
            provider: 'claude',
            account: resolveNonCodexUsageAccount(record, settings, reading),
            rateLimits: reading ?? {
              provider: 'claude',
              session: null,
              weekly: null,
              updatedAt: Date.now(),
              error: null,
              status: 'idle'
            }
          }
        }
        if (reading) {
          return {
            status: 'ok',
            provider: record.provider,
            account: resolveNonCodexUsageAccount(record, settings, reading),
            rateLimits: reading
          }
        }
        return payAsYouGoAccountUsage(record, getProviderDisplayName(rateLimitProvider))
      }
      const abort = new AbortController()
      let timer: ReturnType<typeof setTimeout> | undefined
      try {
        // Capture the adapter read now; usage never enters the conversation's mutation queue.
        const read = adapterRead(record, abort.signal)
        const result = await Promise.race([
          read,
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => {
              abort.abort()
              reject(new Error('Account usage timed out'))
            }, 40_000)
          })
        ])
        const offer = sessionAccountUsageOffer(
          record,
          settings,
          await ctx.runtime.getUsageRateLimits()?.getState()
        )
        return {
          status: 'ok',
          provider: record.provider,
          ...offer,
          account: offer.account ?? {
            kind: 'shared',
            ...(result.live && result.account?.email ? { email: result.account.email } : {})
          },
          rateLimits: result.rateLimits
        }
      } catch (error) {
        if (isCodexMethodNotFoundError(error) || isCodexAppServerUnsupportedError(error)) {
          return { status: 'unsupported', provider: record.provider, reason: 'codexVersion' }
        }
        if (error instanceof CodexUsageApiKeyAuthError) {
          return { status: 'unsupported', provider: record.provider, reason: 'apiKeyAuth' }
        }
        return { status: 'failed', provider: record.provider }
      } finally {
        clearTimeout(timer)
      }
    }
  })
]
