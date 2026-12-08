import type { NativeChatStructuredViewProps } from '../../native-chat-view-types'
import type { useStructuredAgentSession } from '../../session/structured/use-structured-agent-session'
import type { useStructuredNativeChatSubmitReveal } from '../../pane/actions/use-structured-native-chat-submit-reveal'
import type { useNativeChatHostOutage } from '../../host-access/use-native-chat-host-outage'
import { structuredAgentSessionReadFailureNotice } from './structured-agent-session-read-failure-notice'
import { useStructuredAgentSessionStartFailureFacts } from './use-structured-agent-session-start-failure-facts'
import { useStructuredAgentSessionDeliveryNotices } from '../../session/structured/delivery/use-structured-agent-session-delivery-notices'
import { dispatchWasWithdrawn } from '../../../../../../shared/agent-session/requests/structured-agent-session-dispatch-rejection'

export function useStructuredSessionFailureNotices({
  controller,
  submits,
  agent,
  agentLabel,
  hostOutage
}: {
  controller: ReturnType<typeof useStructuredAgentSession>
  submits: ReturnType<typeof useStructuredNativeChatSubmitReveal>
  agent: NativeChatStructuredViewProps['agent']
  agentLabel: string
  hostOutage: ReturnType<typeof useNativeChatHostOutage>
}) {
  const needsFailureFacts =
    submits.queuedMessages.cards.some((card) => card.state === 'returned') ||
    controller.submissions.some(
      (submission) => submission.dispatchState === 'rejected' && !dispatchWasWithdrawn(submission)
    )
  const startFailures = useStructuredAgentSessionStartFailureFacts(
    controller.journalItems,
    needsFailureFacts || agent === 'claude'
  )
  const deliveryNotices = useStructuredAgentSessionDeliveryNotices({
    pending: controller.pending,
    submissions: controller.submissions,
    journalItems: controller.journalItems,
    startFailures,
    agentName: agentLabel
  })
  // A lost contact is the host notice's to say; the read adds only a refusal the host sent.
  const readFailure =
    controller.status === 'error' && !(hostOutage && !controller.readRefusal)
      ? structuredAgentSessionReadFailureNotice(controller.readRefusal)
      : null
  return { startFailures, deliveryNotices, readFailure }
}
