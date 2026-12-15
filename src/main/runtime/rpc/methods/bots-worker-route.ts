import { readBotWorkerRoutes } from '../../../bots/bot-worker-routes'
import { subscriptionAccountId } from '../../../../shared/cc-switch/cc-switch-subscriptions'
import { bindCcSwitchCliRouteOffMain } from '../../../cc-switch/cc-switch-route-worker-client'
import { sameCcSwitchRouteSource } from '../../../cc-switch/cc-switch-session-policy'
import { getStructuredAgentSessionHost } from '../../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { sessionCallerOf } from '../../orchestration/addressing/orchestration-caller-identity'
import { OrchestrationError } from '../../orchestration/orchestration-error'
import type { RpcContext } from '../core'
import { itemsWriter } from './bots-items-caller'

export async function checkedWorkerRoute(
  id: string,
  context: Pick<RpcContext, 'runtime' | 'orchestrationCaller'>
) {
  const { runtime, orchestrationCaller } = context
  const sessionId = sessionCallerOf(orchestrationCaller)?.sessionId ?? undefined
  const { bot } = itemsWriter(sessionId, { runtime, pairedDeviceId: undefined })
  const [worker] = await readBotWorkerRoutes(
    runtime.botChatTreeIndex,
    bot,
    runtime.requireStore().getSettings(),
    [id]
  )
  const record = worker && getStructuredAgentSessionHost()?.deps.store.getRecord(worker.sessionId)
  if (!worker || !record) {
    throw new OrchestrationError(
      'invalid_argument',
      'This worker route is unavailable to the calling bot.'
    )
  }
  const { agent, providerId, model, effort } = worker
  const binding = record.ccSwitch
  if (
    binding &&
    (binding.route.providerId !== providerId ||
      binding.route.model !== model ||
      binding.route.effort !== effort)
  ) {
    throw new OrchestrationError(
      'invalid_argument',
      'The worker route changed. Select the worker again.'
    )
  }
  // An endpoint match identifies a label, but cannot prove that the CLI uses that provider's key.
  const reusedBinding =
    providerId && (binding || subscriptionAccountId(providerId))
      ? await bindCcSwitchCliRouteOffMain({
          app: agent,
          providerId,
          model,
          ...(effort ? { effort } : {})
        })
      : undefined
  if (binding && (!reusedBinding || !sameCcSwitchRouteSource(binding, reusedBinding))) {
    throw new OrchestrationError(
      'invalid_argument',
      'The worker provider changed. Select it again in the worker chat.'
    )
  }
  const resolvedRoute = reusedBinding
    ? { binding: reusedBinding }
    : { home: record.launchedAccount?.accountHome ?? record.accountHome }
  return { agent, model, effort, resolvedRoute }
}
