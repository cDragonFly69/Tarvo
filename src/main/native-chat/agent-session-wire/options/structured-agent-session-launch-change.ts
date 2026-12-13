import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import type { AgentSessionRecordStore } from '../../../runtime/agent-session/records/agent-session-record-store'
import type { StructuredAgentSessionHostSession } from '../host/structured-agent-session-host-types'
import {
  stopIdleStructuredAgentSessionChild,
  structuredAgentSessionChildOwesWork
} from '../recovery/structured-agent-session-outgrown-child'
import { captureHostStructuredAgentSessionWork } from '../observations/structured-agent-session-read-work'
import { readJournalSqlWorkAnswerOnce } from '../../agent-session-journal/journal-sql-work-answer'

export const AGENT_LAUNCH_CHANGE_BUSY =
  'Wait for this chat’s current work and queued messages to finish before changing its API provider.'

type IdleStop = Parameters<typeof stopIdleStructuredAgentSessionChild>[2]

export function createStructuredAgentSessionLaunchChanges(input: {
  store: AgentSessionRecordStore
  sessions: ReadonlyMap<string, StructuredAgentSessionHostSession>
  serialize: <T>(id: string, task: () => Promise<T>) => Promise<T>
  delivering: (id: string) => boolean
  retainedWork: (id: string) => IdleStop['work']
  stopAgent: IdleStop['stopAgent']
  publish: (id: string) => void
}) {
  const { store, sessions } = input
  const launchChangeWork = (id: string): IdleStop['work'] => ({
    ...input.retainedWork(id),
    // An open bot dispatch survives child restart and must not lock an idle worker out of switching providers.
    hasOpenDispatch: () => false
  })
  const canChange = async (id: string): Promise<boolean> => {
    const session = sessions.get(id)
    const record = store.getRecord(id)
    if (
      !session ||
      !record ||
      store.readOnly ||
      record.lease.unreconciled ||
      input.delivering(id) ||
      session.child?.phase === 'starting' ||
      session.child?.close ||
      (!session.child && (record.lease.claimStatus !== 'released' || record.lease.ownerProcess))
    ) {
      return false
    }
    const queued = await session.journal.reads.input({ kind: 'first-queued' })
    return (
      !queued.submission &&
      (await session.journal.reads.pendingSubmissions()).length === 0 &&
      !(await structuredAgentSessionChildOwesWork(launchChangeWork(id)))
    )
  }
  return {
    canChange,
    change: <T>(
      id: string,
      commit: (assertCurrent: () => void, live: boolean) => Promise<T>,
      options?: { allowLive?: (record: AgentSessionRecord) => boolean }
    ): Promise<T> =>
      input.serialize(id, async () => {
        const record = store.requireWritableRecord(id)
        const refuse = () => {
          throw new Error(AGENT_LAUNCH_CHANGE_BUSY)
        }
        if (!record.lease.unreconciled && options?.allowLive?.(record)) {
          const assertLive = () => {
            const latest = store.requireWritableRecord(id)
            if (latest.lease.unreconciled || !options.allowLive?.(latest)) {
              refuse()
            }
          }
          assertLive()
          const result = await commit(assertLive, true)
          input.publish(id)
          return result
        }
        const admitted = store.admittedSendCount(id)
        const current = () => store.admittedSendCount(id) === admitted && !input.delivering(id)
        if (!(await canChange(id)) || !current()) {
          return refuse()
        }
        const session = sessions.get(id)!
        await stopIdleStructuredAgentSessionChild(id, session, {
          work: launchChangeWork(id),
          committed: current,
          stopAgent: input.stopAgent,
          currentWorkOnce: () =>
            readJournalSqlWorkAnswerOnce(
              session.journal,
              () => captureHostStructuredAgentSessionWork({ store, sessions }, id, session.journal),
              { kind: 'child-work' }
            )
        })
        if (session.child || !(await canChange(id))) {
          return refuse()
        }
        const assertCurrent = () => {
          if (!current() || sessions.get(id) !== session || session.child) {
            refuse()
          }
        }
        assertCurrent()
        const result = await commit(assertCurrent, false)
        input.publish(id)
        return result
      })
  }
}
