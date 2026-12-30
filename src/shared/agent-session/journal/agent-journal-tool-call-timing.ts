import type { AgentJournalItemBody, AgentJournalRenderItem } from './agent-session-journal-types'

/** Only Codex reports how long a call took; for the rest the host times it from first sight to its end. */
export function withHostToolCallDuration(
  body: AgentJournalItemBody,
  previous: Pick<AgentJournalRenderItem, 'body' | 'observedAt'> | undefined,
  observedAt: number
): AgentJournalItemBody {
  if (
    body.kind !== 'tool-call' ||
    body.state === 'running' ||
    body.durationMs !== undefined ||
    previous?.body.kind !== 'tool-call'
  ) {
    return body
  }
  // A later revision of an ended call, such as its full output, keeps the time already measured.
  const durationMs =
    previous.body.state === 'running'
      ? Math.max(0, observedAt - previous.observedAt)
      : previous.body.durationMs
  return durationMs === undefined ? body : { ...body, durationMs }
}
