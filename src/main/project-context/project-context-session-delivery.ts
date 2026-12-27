import type { ProjectContextSnapshot } from '../../shared/project-context/project-context-contract'
import { projectContextPacket } from './project-context-packet'
import type { ProjectContextPacket } from './project-context-store'

const MAX_DELIVERED_SESSIONS = 2_000

export const PROJECT_CONTEXT_SHARING_DISABLED_NOTICE =
  'Sharing: disabled. Disregard earlier shared project-context entries.'
export const PROJECT_CONTEXT_CLEARED_NOTICE =
  'Tavro project context cleared (0 active entries). Disregard earlier shared project-context entries.'

type DeliveredSessionState = {
  fingerprint: string
  hadEntries: boolean
  enabled: boolean
}

export type ProjectContextDeliveryPlan =
  | { kind: 'skip' }
  | { kind: 'notice'; text: string; given: () => void }
  | { kind: 'prepare'; prepare: () => Promise<{ text: string; given: () => void }> }

export class ProjectContextSessionDelivery {
  private readonly delivered = new Map<string, DeliveredSessionState>()

  private record(sessionId: string, state: DeliveredSessionState): void {
    this.delivered.delete(sessionId)
    this.delivered.set(sessionId, state)
    if (this.delivered.size > MAX_DELIVERED_SESSIONS) {
      const oldest = this.delivered.keys().next().value
      if (oldest !== undefined) {
        this.delivered.delete(oldest)
      }
    }
  }

  plan(
    snapshot: ProjectContextSnapshot,
    recipient: Omit<ProjectContextPacket, 'entries'>,
    preparePacket: (
      build: (latest: ProjectContextSnapshot) => {
        text: string
        packet: ProjectContextPacket
        fingerprint: string
      }
    ) => Promise<string>
  ): ProjectContextDeliveryPlan {
    const previous = this.delivered.get(recipient.sessionId)
    if (!snapshot.enabled) {
      if (previous && !previous.enabled) {
        return { kind: 'skip' }
      }
      return {
        kind: 'notice',
        text: PROJECT_CONTEXT_SHARING_DISABLED_NOTICE,
        given: () =>
          this.record(recipient.sessionId, {
            fingerprint: 'disabled',
            hadEntries: false,
            enabled: false
          })
      }
    }
    // Use a query-independent deterministic snapshot so consecutive turns preserve prompt caching.
    const preview = projectContextPacket(snapshot, recipient, '')
    if (preview.packet.entries.length === 0) {
      if (!previous?.hadEntries) {
        return { kind: 'skip' }
      }
      return {
        kind: 'notice',
        text: PROJECT_CONTEXT_CLEARED_NOTICE,
        given: () =>
          this.record(recipient.sessionId, {
            fingerprint: 'empty',
            hadEntries: false,
            enabled: true
          })
      }
    }
    if (previous?.enabled && previous.fingerprint === preview.fingerprint) {
      return { kind: 'skip' }
    }
    return {
      kind: 'prepare',
      prepare: async () => {
        let nextFingerprint = preview.fingerprint
        let nextEntryCount = preview.packet.entries.length
        const text = await preparePacket((latest) => {
          const built = projectContextPacket(latest, recipient, '')
          nextFingerprint = built.fingerprint
          nextEntryCount = built.packet.entries.length
          return built
        })
        return {
          text,
          given: () =>
            this.record(recipient.sessionId, {
              fingerprint: nextFingerprint,
              hadEntries: nextEntryCount > 0,
              enabled: true
            })
        }
      }
    }
  }
}
