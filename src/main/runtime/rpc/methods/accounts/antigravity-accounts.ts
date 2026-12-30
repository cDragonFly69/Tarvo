import { join } from 'node:path'
import { defineMethod, defineStreamingMethod, type RpcContext } from '../../core'
import { rpcCallerOperationKey } from '../../callers/rpc-caller-identity'
import type { TavroRuntimeService } from '../../../tavro-runtime'
import {
  AntigravityAccountMutationParams,
  AntigravityAccountTargetParams,
  AntigravityChatApiKeySaveParams,
  AntigravityChatSignInCompleteParams,
  AntigravityChatSignInFlowParams,
  AntigravityChatSignInStartParams
} from '../../../../../shared/rpc-contract/accounts/antigravity-accounts-params'
import { AntigravityChatAuthConfigSchema } from '../../../../../shared/agent-accounts/antigravity/antigravity-chat-auth-config'
import { getAntigravityAccountService } from '../../../../antigravity/native-account-host'
import { removeAntigravityAccountHome } from '../../../../antigravity/antigravity-account-home'
import { antigravityAgyTavroAccountHome } from '../../../../antigravity/antigravity-agy-tavro-home'
import { ANTIGRAVITY_CHAT_HOME_FOLDER } from '../../../../antigravity/antigravity-chat-home'
import { agentModelCatalogFingerprint } from '../../../../native-chat/agent-model-catalog/agent-model-catalog-fingerprint'
import { agentModelCatalogStore } from '../../../../native-chat/agent-model-catalog/agent-model-catalog-store'
import {
  readAgySignInInBackground,
  restartIdleAgyChats,
  sharedAgyLaunchHome,
  withAntigravityChatBackend
} from './antigravity-chat-backend'
import {
  lastAntigravityAgySignedOut,
  noteAgyLoginChanged,
  onAntigravityChatApiKeyChanged
} from '../../../../antigravity/antigravity-chat-route'
import {
  antigravityHostCatalogFingerprints,
  readyAntigravityHostAcpVersion
} from '../../../../antigravity/antigravity-host-acp'
import {
  cancelAntigravityChatSignIn,
  completeAntigravityChatSignIn,
  readAntigravityChatSignInStatus,
  startAntigravityChatSignIn,
  subscribeAntigravityChatSignIn
} from '../../../../antigravity/antigravity-chat-sign-in'
import { bindStructuredAgentSessionStream } from '../structured-sessions/subscriptions/structured-agent-session-status-stream'
import { resolveHostStructuredAgentLaunchEnvironment } from '../../../agent-session/launch/structured-agent-launch-support'
import {
  countStructuredAgentChats,
  stopStructuredAgentChats
} from '../../../agent-session/lifecycle/structured-agent-chat-stop'

import {
  readAntigravityChatAuthConfig,
  applyAntigravityChatAuthConfig
} from '../../../../antigravity/antigravity-chat-auth-settings'
import {
  clearAntigravityChatApiKey,
  readAntigravityChatApiKeyStatus,
  storeAntigravityChatApiKey
} from '../../../../antigravity/antigravity-chat-api-key'
import { detectAntigravityChatAuth } from '../../../../antigravity/antigravity-chat-auth-detect'
import { getProfileUserDataPath } from '../../../../tavro-profiles/profile-storage-paths'
import { createAgySignInHost } from './antigravity-chat-sign-in-host'

const stopLiveChats = () => stopStructuredAgentChats('antigravity', 'Antigravity')

// Running chats hold the old key until they start again.
const restartLiveChats = (): Promise<void> =>
  stopLiveChats().catch((error: unknown) =>
    console.warn('[antigravity] chats kept the previous key:', error)
  )

const chatLaunchEnv = (runtime: TavroRuntimeService) => () =>
  resolveHostStructuredAgentLaunchEnvironment('antigravity', runtime.requireStore().getSettings())

const apiKeyStatus = (runtime: TavroRuntimeService) =>
  readAntigravityChatApiKeyStatus(chatLaunchEnv(runtime))

function detectChatAuth(runtime: TavroRuntimeService) {
  // One environment read serves the key check and the ADC lookup. It serves the shell capture
  // chats launch from, refreshed in the background at most every 10s; it waits only for the
  // first capture after a start, so a GEMINI_API_KEY exported by the profile is seen.
  const env = chatLaunchEnv(runtime)()
  const launchEnv = () => env
  return detectAntigravityChatAuth({
    config: () => readAntigravityChatAuthConfig(runtime.requireStore()),
    launchEnv,
    apiKeyStatus: () => readAntigravityChatApiKeyStatus(launchEnv),
    liveChats: () => countStructuredAgentChats('antigravity'),
    agyVersion: readyAntigravityHostAcpVersion,
    agySignedOut: lastAntigravityAgySignedOut
  })
}

function antigravityTavroHomeCatalogFingerprints(): string[] {
  const data = getProfileUserDataPath()
  return [
    antigravityAgyTavroAccountHome(data),
    { variable: 'GEMINI_HOME', path: join(data, ANTIGRAVITY_CHAT_HOME_FOLDER) }
  ].map((accountHome) =>
    agentModelCatalogFingerprint({ agent: 'antigravity', accountHome, wslDistro: null })
  )
}

/** What agy's own login served: the model lists taken with it, the chats running on it, and the
 *  checks that vouched for it. The catalog of the HOME chats launch with goes once that is known. */
function forgetAgyLogin(
  runtime: TavroRuntimeService,
  alreadyNoted = false,
  incomingId?: string
): Promise<void> {
  if (!alreadyNoted) {
    noteAgyLoginChanged()
  }
  void runtime
    .getUsageRateLimits()
    ?.refreshForAntigravityAccountChange(incomingId)
    .catch((error: unknown) =>
      console.warn('[rate-limits] Failed to refresh Antigravity usage after account change:', error)
    )
  const launchHome = sharedAgyLaunchHome(runtime)
  // Tavro's homes list with agy's Google login too (Enterprise, the retired server's chats).
  const own = [
    ...antigravityHostCatalogFingerprints(),
    ...antigravityTavroHomeCatalogFingerprints()
  ]
  agentModelCatalogStore.forgetSeenRows(own)
  // A listing started after the change, such as a Refresh, is already the new login's.
  const before = agentModelCatalogStore.runningListings()
  void launchHome.then((home) => {
    const launch = home ? antigravityHostCatalogFingerprints(home) : []
    agentModelCatalogStore.forgetSeenRows(
      launch.filter((key) => !own.includes(key)),
      before
    )
  })
  return restartIdleAgyChats({ runtime: 'host' })
}

/** The caller a sign-in belongs to, as its transport proved it; one it can't name gets none. */
function signInOwner({ caller }: Pick<RpcContext, 'caller'>): string {
  if (!caller) {
    throw new Error('This client cannot sign Antigravity in.')
  }
  return rpcCallerOperationKey(caller)
}

export const ANTIGRAVITY_ACCOUNT_METHODS = [
  defineMethod({
    name: 'accounts.antigravityList',
    permission: 'workspace',
    params: AntigravityAccountTargetParams,
    handler: async (target, ctx) =>
      withAntigravityChatBackend(
        ctx.runtime,
        target,
        await (await getAntigravityAccountService(target)).listAccounts({ refreshProfiles: true })
      )
  }),
  defineMethod({
    name: 'accounts.antigravityAddCurrent',
    permission: 'accounts-admin',
    params: AntigravityAccountTargetParams,
    handler: async (target, ctx) =>
      withAntigravityChatBackend(
        ctx.runtime,
        target,
        await (await getAntigravityAccountService(target)).addCurrentAccount()
      )
  }),
  defineMethod({
    name: 'accounts.antigravitySelect',
    permission: 'accounts-admin',
    params: AntigravityAccountMutationParams,
    handler: async ({ target, accountId }, ctx) => {
      const service = await getAntigravityAccountService(target)
      let switched = false
      const state = await service.selectAccount(accountId, () => {
        switched = true
        // Advance login generation under selectAccount's serialization lock before any launch can proceed.
        if (target.runtime === 'host') {
          noteAgyLoginChanged()
        }
      })
      // Chats run only on the host's agy; what they listed belongs to the previous account.
      if (target.runtime === 'host' && switched) {
        await forgetAgyLogin(ctx.runtime, true, accountId)
        // Warm agy's sign-in status asynchronously instead of blocking account switch for up to 1.5s.
        readAgySignInInBackground(ctx.runtime)
        return state
      }
      await restartIdleAgyChats(target)
      return withAntigravityChatBackend(ctx.runtime, target, state)
    }
  }),
  defineMethod({
    name: 'accounts.antigravityRemove',
    permission: 'accounts-admin',
    params: AntigravityAccountMutationParams,
    handler: async ({ target, accountId }, ctx) => {
      const state = await (await getAntigravityAccountService(target)).removeAccount(accountId)
      if (target.runtime === 'host') {
        await removeAntigravityAccountHome(getProfileUserDataPath(), accountId)
      }
      return withAntigravityChatBackend(ctx.runtime, target, state)
    }
  }),
  defineMethod({
    name: 'accounts.antigravityChatSignInStart',
    permission: 'accounts-admin',
    params: AntigravityChatSignInStartParams,
    handler: async ({ intent }, ctx) => {
      const owner = signInOwner(ctx)
      // Adding an account replaces agy's login, so the one it has is saved first; a failed save
      // refuses the sign-in rather than lose that login.
      if (intent === 'changeAccount') {
        const accounts = await getAntigravityAccountService({ runtime: 'host' })
        if ((await accounts.listAccounts()).currentAccount) {
          await accounts.addCurrentAccount()
        }
      }
      return startAntigravityChatSignIn(
        createAgySignInHost(ctx, () => forgetAgyLogin(ctx.runtime)),
        owner,
        intent
      )
    }
  }),
  defineStreamingMethod({
    name: 'accounts.antigravityChatSignInSubscribe',
    permission: 'accounts-admin',
    params: null,
    handler: async (_, ctx, emit) => {
      // A caller with no identity owns no flow, so it sees every flow as another client's.
      const owner = ctx.caller ? rpcCallerOperationKey(ctx.caller) : ''
      const frame = ctx.requestId ? `:${ctx.requestId}` : ''
      const subscriptionId = `antigravityChatSignIn:${ctx.connectionId ?? 'local'}${frame}`
      let dispose = (): void => {}
      const stream = bindStructuredAgentSessionStream(ctx, subscriptionId, () => dispose())
      if (stream.isClosed()) {
        return
      }
      dispose = subscribeAntigravityChatSignIn(() => emit(readAntigravityChatSignInStatus(owner)))
      emit(readAntigravityChatSignInStatus(owner))
      readAgySignInInBackground(ctx.runtime)
    }
  }),
  defineMethod({
    name: 'accounts.antigravityChatSignInCancel',
    permission: 'accounts-admin',
    params: AntigravityChatSignInFlowParams,
    handler: async ({ flowId }, ctx) => cancelAntigravityChatSignIn(signInOwner(ctx), flowId)
  }),
  defineMethod({
    name: 'accounts.antigravityChatSignInComplete',
    permission: 'accounts-admin',
    params: AntigravityChatSignInCompleteParams,
    handler: async ({ flowId, callbackUrl }, ctx) =>
      completeAntigravityChatSignIn(signInOwner(ctx), flowId, callbackUrl)
  }),
  defineMethod({
    name: 'accounts.antigravityChatAuthGet',
    permission: 'accounts-admin',
    params: null,
    handler: (_, ctx) => readAntigravityChatAuthConfig(ctx.runtime.requireStore())
  }),
  defineMethod({
    name: 'accounts.antigravityChatAuthApply',
    permission: 'accounts-admin',
    params: AntigravityChatAuthConfigSchema,
    handler: (config, ctx) =>
      applyAntigravityChatAuthConfig(ctx.runtime.requireStore(), config, stopLiveChats)
  }),
  defineMethod({
    name: 'accounts.antigravityChatApiKeyStatus',
    permission: 'accounts-admin',
    params: null,
    handler: (_, ctx) => apiKeyStatus(ctx.runtime)
  }),
  defineMethod({
    name: 'accounts.antigravityChatAuthDetect',
    permission: 'accounts-admin',
    params: null,
    handler: (_, ctx) => {
      readAgySignInInBackground(ctx.runtime)
      return detectChatAuth(ctx.runtime)
    }
  }),
  defineMethod({
    name: 'accounts.antigravityChatApiKeySave',
    permission: 'accounts-admin',
    params: AntigravityChatApiKeySaveParams,
    handler: async ({ apiKey }, ctx) => {
      await storeAntigravityChatApiKey(apiKey)
      onAntigravityChatApiKeyChanged()
      await restartLiveChats()
      return apiKeyStatus(ctx.runtime)
    }
  }),
  defineMethod({
    name: 'accounts.antigravityChatApiKeyClear',
    permission: 'accounts-admin',
    params: null,
    handler: async (_, ctx) => {
      await clearAntigravityChatApiKey()
      onAntigravityChatApiKeyChanged()
      await restartLiveChats()
      return apiKeyStatus(ctx.runtime)
    }
  })
] as const
