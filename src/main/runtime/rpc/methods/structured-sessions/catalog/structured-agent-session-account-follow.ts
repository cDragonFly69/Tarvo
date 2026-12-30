import { OptionsParams } from '../../../../../../shared/rpc-contract/structured-agent-session/structured-agent-session-params'
import { defineMethod } from '../../../core'
import { requireInstalledStructuredHost } from '../creation/structured-agent-session-gate'

export const STRUCTURED_AGENT_SESSION_ACCOUNT_FOLLOW_METHODS = [
  defineMethod({
    // Moves one chat to the account now selected; every other started chat stays on its own.
    name: 'agentSession.followSelectedAccount',
    permission: 'accounts-admin',
    params: OptionsParams,
    handler: async ({ sessionId }, ctx): Promise<null> => {
      const host = await requireInstalledStructuredHost(ctx, sessionId)
      const { store } = host.deps
      await host.serialize(sessionId, async () => {
        store.requireWritableRecord(sessionId)
        await store.updateRecord(sessionId, { kind: 'follow-selected-account', now: Date.now() })
      })
      // A busy chat finishes its turn first; its next send starts on the new account.
      await host.releaseOffAccount(sessionId, () => true)
      return null
    }
  })
] as const
