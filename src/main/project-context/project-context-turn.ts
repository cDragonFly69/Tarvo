import type { StructuredAgentSessionTurnContext } from '../native-chat/agent-session-wire/structured-agent-session-turn-context'
import type { AgentJournalMessageItem } from '../../shared/agent-session/journal/agent-session-journal-types'
import type { ProjectContextService } from './project-context-service'
import { agentSessionHostStatusBody } from '../../shared/agent-session/view/agent-session-host-status-rows'

const MAX_UNAVAILABLE_NOTED_SESSIONS = 2_000

export function withProjectMemory(
  service: ProjectContextService,
  previous: StructuredAgentSessionTurnContext | undefined
): StructuredAgentSessionTurnContext {
  const unavailableNoted = new Set<string>()
  const noteUnavailable = (sessionId: string): void => {
    unavailableNoted.delete(sessionId)
    unavailableNoted.add(sessionId)
    if (unavailableNoted.size > MAX_UNAVAILABLE_NOTED_SESSIONS) {
      const oldest = unavailableNoted.values().next().value
      if (oldest !== undefined) {
        unavailableNoted.delete(oldest)
      }
    }
  }
  const combine = async (
    prior: Promise<Awaited<ReturnType<StructuredAgentSessionTurnContext['plan']>>>,
    sessionId: string,
    clientMessageId?: string,
    message?: AgentJournalMessageItem
  ) => {
    const [existing, shared] = await Promise.all([
      prior,
      service
        .plan(sessionId, clientMessageId, message)
        .then((result) => {
          unavailableNoted.delete(sessionId)
          return result
        })
        .catch((error: unknown) => {
          service.deps.warn('Project memory skipped for this turn.', error)
          if (unavailableNoted.has(sessionId)) {
            return null
          }
          return {
            text: 'Project memory unavailable. Disregard earlier shared project-context packets for this turn.',
            note: agentSessionHostStatusBody('project-memory-skipped'),
            given: () => {
              noteUnavailable(sessionId)
            }
          }
        })
    ])
    if (!shared) {
      return existing
    }
    return {
      ...existing,
      ...(!existing?.note && 'note' in shared ? { note: shared.note } : {}),
      text: existing?.text ?? '',
      developerContext: [existing?.developerContext, shared.text].filter(Boolean).join('\n\n'),
      given: (receipt) => {
        existing?.given(receipt)
        shared.given()
      }
    }
  }
  return {
    ...previous,
    plan: (id, message, held, delivery) =>
      combine(
        previous?.plan(id, message, held, delivery) ?? Promise.resolve(null),
        id,
        delivery?.clientMessageId,
        message
      ),
    launchUpdate: (id, held, delivery) =>
      combine(
        previous?.launchUpdate?.(id, held, delivery) ?? Promise.resolve(null),
        id,
        delivery?.clientMessageId
      )
  }
}
