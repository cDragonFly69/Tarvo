import type { StructuredAgentSessionTurnContext } from '../native-chat/agent-session-wire/structured-agent-session-turn-context'
import type { AgentJournalMessageItem } from '../../shared/agent-session/journal/agent-session-journal-types'
import type { ProjectContextService } from './project-context-service'
import { agentSessionHostStatusBody } from '../../shared/agent-session/view/agent-session-host-status-rows'

export function withProjectMemory(
  service: ProjectContextService,
  previous: StructuredAgentSessionTurnContext | undefined
): StructuredAgentSessionTurnContext {
  const combine = async (
    prior: Promise<Awaited<ReturnType<StructuredAgentSessionTurnContext['plan']>>>,
    sessionId: string,
    clientMessageId?: string,
    message?: AgentJournalMessageItem
  ) => {
    const [existing, shared] = await Promise.all([
      prior,
      service.plan(sessionId, clientMessageId, message).catch((error: unknown) => {
        service.deps.warn('Project memory skipped for this turn.', error)
        return {
          text: 'Project memory unavailable. Disregard earlier shared project-context packets for this turn.',
          note: agentSessionHostStatusBody('project-memory-skipped'),
          given: () => {}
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
      given: existing?.given ?? shared.given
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
