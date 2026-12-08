/** Bump only alongside a read-time upcaster in `journal-row-schema.ts`. */
/** v3 introduced turn items; other rows stay v2. The first v3 row stops older hosts writing (read-only on released builds, failed load here) rather than allowing truncation. */
export const AGENT_SESSION_JOURNAL_SCHEMA_VERSION = 4
export const AGENT_SESSION_JOURNAL_TURN_ITEM_SCHEMA_VERSION = 3
/** v4 queue rows make older builds keep the chat read-only; other rows retain their own version. */
export const AGENT_SESSION_JOURNAL_QUEUE_SCHEMA_VERSION = 4
const AGENT_SESSION_JOURNAL_PRE_TURN_SCHEMA_VERSION = 2

export function journalRowSchemaVersion(bodies: readonly { kind: string }[]): number {
  return bodies.some((body) => body.kind === 'turn')
    ? AGENT_SESSION_JOURNAL_TURN_ITEM_SCHEMA_VERSION
    : AGENT_SESSION_JOURNAL_PRE_TURN_SCHEMA_VERSION
}
