import type {
  StructuredAgentSessionCaller,
  StructuredAgentSessionConversationLifetime
} from '../host/structured-agent-session-host-types'
import type { StructuredAgentSessionAttachContext } from './structured-agent-session-attach-context'
import type { AgentSessionAttachParams } from './structured-agent-session-attach'
import { attachStructuredAgentSession } from './structured-agent-session-attach-orchestration'
import {
  createStructuredAgentSession,
  type StructuredAgentSessionCreateOptions
} from './structured-agent-session-create'
import { createStructuredAgentSessionPrewarmer } from '../startup/structured-agent-session-prewarm'

export function structuredAgentSessionEntryDelegates(
  context: () => StructuredAgentSessionAttachContext,
  lifetime: () => Pick<StructuredAgentSessionConversationLifetime, 'isDisposed' | 'stopAgent'>
) {
  const prewarmer = createStructuredAgentSessionPrewarmer({
    attachContext: context,
    serialize: (id, task) => context().serialize(id, task),
    trackStart: (start) => context().tasks.trackAttach(start),
    isDisposed: () => lifetime().isDisposed(),
    now: () => context().now()
  })
  return {
    attach: (
      caller: StructuredAgentSessionCaller,
      params: AgentSessionAttachParams,
      options?: Parameters<typeof attachStructuredAgentSession>[3]
    ) => attachStructuredAgentSession(context(), caller.callerKey, params, options),
    create: (
      caller: StructuredAgentSessionCaller,
      params: AgentSessionAttachParams,
      options?: StructuredAgentSessionCreateOptions
    ) => createStructuredAgentSession(context(), caller, params, options),
    prewarm: prewarmer.prewarm,
    cancelDraftPrewarm: async (id: string) => {
      await prewarmer.cancelDraft(id)
      const session = context().sessions.get(id)
      if (session?.prewarmedDraft && session.child?.phase === 'starting') {
        await lifetime().stopAgent(id, { cause: 'evict', resting: true })
      }
    }
  }
}
