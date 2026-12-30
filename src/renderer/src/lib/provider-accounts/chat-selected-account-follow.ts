import { callStructuredAgentSession } from '@/runtime/native-chat/requests/structured-agent-session-call'
import { RuntimeRpcCallError } from '@/runtime/rpc/calls/runtime-rpc-result'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'

/** Moves one chat to the account now selected on its host; other chats stay on theirs. */
export async function followSelectedAccount(
  sessionId: string,
  target: RuntimeClientTarget = { kind: 'local' }
): Promise<void> {
  try {
    await callStructuredAgentSession(target, 'agentSession.followSelectedAccount', { sessionId })
  } catch (error) {
    // Older servers move every chat with the selection, so there is nothing to ask for.
    if (!(error instanceof RuntimeRpcCallError && error.code === 'method_not_found')) {
      throw error
    }
  }
}
