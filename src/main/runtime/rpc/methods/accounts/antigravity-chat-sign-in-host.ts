import { isAbsolute } from 'node:path'
import { nodeProxyFetch } from '../../../../network/node-proxy-fetch'
import type { RpcContext } from '../../core'
import { resolveHostStructuredAgentLaunchEnvironment } from '../../../agent-session/launch/structured-agent-launch-support'
import { acpHostBackendInput } from '../../../../acp/launch/acp-launch-command'
import { ANTIGRAVITY_LAUNCH_SPEC } from '../../../../antigravity/antigravity-acp-launch-spec'
import { getProfileUserDataPath } from '../../../../tavro-profiles/profile-storage-paths'
import type { AntigravityChatSignInHost } from '../../../../antigravity/antigravity-chat-sign-in'
import { AntigravitySignInSentence } from '../../../../antigravity/antigravity-chat-account'
import { getAntigravityAccountService } from '../../../../antigravity/native-account-host'
import { ensureManagedAgentCliInstalled } from '../host-management/managed-runtime-install'

const GOOGLE_CONNECT_TIMEOUT_MS = 5000

/** Only retry a credential-free connection, never agy's single-use code exchange. */
async function googleReachable(env: Record<string, string>, signal: AbortSignal): Promise<boolean> {
  for (let attempt = 0; attempt < 2; attempt++) {
    signal.throwIfAborted()
    try {
      const response = await nodeProxyFetch(
        'https://oauth2.googleapis.com/token',
        {
          method: 'HEAD',
          redirect: 'error',
          signal: AbortSignal.any([signal, AbortSignal.timeout(GOOGLE_CONNECT_TIMEOUT_MS)])
        },
        env
      )
      // Google normally returns 404 or 405 for HEAD on this POST-only endpoint.
      if (response.status !== 407 && response.status < 500) {
        return true
      }
    } catch {
      signal.throwIfAborted()
    }
  }
  return false
}

/** Signs agy in where chats on agy's own home run it, with their environment. */
export const createAgySignInHost = (
  ctx: RpcContext,
  onSignedIn: () => void
): AntigravityChatSignInHost => ({
  agy: async (signal) => {
    const settings = ctx.runtime.requireStore().getSettings()
    const shellEnv = await resolveHostStructuredAgentLaunchEnvironment('antigravity', settings)
    signal.throwIfAborted()
    const resolveInput = () =>
      acpHostBackendInput(
        ANTIGRAVITY_LAUNCH_SPEC,
        shellEnv,
        getProfileUserDataPath(),
        ctx.runtime.requireStore().getSettings()
      )
    let input = await resolveInput()
    if (!input || !isAbsolute(input.command)) {
      if (settings.antigravityManagedAgyEnabled === false) {
        throw new AntigravitySignInSentence(
          "Tavro's Antigravity runtime is disabled. Enable it in Settings > Agents or install agy on this host, then try again."
        )
      }
      try {
        await ensureManagedAgentCliInstalled('antigravity', ctx, signal)
      } catch (cause) {
        signal.throwIfAborted()
        throw new AntigravitySignInSentence(
          cause instanceof Error ? cause.message : 'Antigravity could not be installed.',
          { cause }
        )
      }
      signal.throwIfAborted()
      input = await resolveInput()
    }
    signal.throwIfAborted()
    if (!input || !isAbsolute(input.command)) {
      throw new AntigravitySignInSentence(
        'The installed Antigravity runtime could not be found. Check Settings > Agents and try again.'
      )
    }
    const env = { ...input.env }
    for (const key of input.envToDelete) {
      delete env[key]
    }
    const probe =
      env.HTTPS_PROXY || env.https_proxy ? () => googleReachable(env, signal) : undefined
    return { command: input.command, env, probe }
  },
  signedIn: async (_intent, signal) => {
    try {
      const accounts = await getAntigravityAccountService({ runtime: 'host' })
      await accounts.addCurrentAccount({ select: true, signal })
      signal.throwIfAborted()
      onSignedIn()
    } catch (cause) {
      signal.throwIfAborted()
      throw new AntigravitySignInSentence(
        cause instanceof Error
          ? cause.message
          : 'The signed-in Antigravity account could not be saved.',
        { cause }
      )
    }
  }
})
