// Replace a chat's agent the chat outgrew: before a send's handover, or after an account switch.

import type { AgentJournalSubmission } from '../../../../shared/agent-session/journal/agent-session-journal-types'
import type { StructuredAgentSessionClientDelivery } from '../publication/subscribers/structured-agent-session-client-delivery'
import type {
  StructuredAgentSessionHostDeps,
  StructuredAgentSessionHostSession
} from '../host/structured-agent-session-host-types'
import { currentAgyLoginGeneration } from '../../../antigravity/antigravity-chat-route'
import { currentShieldIsolationGeneration } from '../../../security/shield/shield-isolation-generation'
import {
  retireOutgrownStructuredAgentSessionChild,
  stopIdleStructuredAgentSessionChild
} from '../recovery/structured-agent-session-outgrown-child'
import type { ShieldModeReleaseOutcome } from '../host/structured-agent-session-shield-switch'
import { readJournalSqlWorkAnswerOnce } from '../../agent-session-journal/journal-sql-work-answer'
import { captureHostStructuredAgentSessionWork } from '../observations/structured-agent-session-read-work'
import {
  structuredAgentSessionLaunchPermission,
  structuredAgentSessionInputCompilerPermission
} from '../options/structured-agent-session-launch-permission'

type RetirementDeps = Parameters<typeof retireOutgrownStructuredAgentSessionChild>[2]

type StructuredAgentSessionOutgrownRetirement = (
  sessionId: string,
  continuingId: string | undefined,
  next: AgentJournalSubmission | undefined,
  /** An account switch, told of a selection while `committed()` holds. */
  committed?: () => boolean
) => Promise<void>

export function createStructuredAgentSessionOutgrownRetirement(input: {
  deps: StructuredAgentSessionHostDeps
  sessions: ReadonlyMap<string, StructuredAgentSessionHostSession>
  retainedWork: (sessionId: string, continuingId?: string) => RetirementDeps['work']
  readStopping: StructuredAgentSessionClientDelivery['readStopping']
  stopOutgrownAgent: (sessionId: string, onlyIf?: () => boolean) => Promise<void>
}): StructuredAgentSessionOutgrownRetirement {
  const { deps, sessions } = input
  const { launchTools } = deps
  const workHost = { store: deps.store, sessions }
  return async (sessionId, continuingId, next, committed) => {
    // Defer retirement while personal Stop holds handover; its next step decides.
    const session = (await input.readStopping(sessionId)) ? undefined : sessions.get(sessionId)
    await retireOutgrownStructuredAgentSessionChild(sessionId, session, {
      next,
      requiresModelTransitionRestart: (submission) =>
        session?.child?.phase === 'ready' &&
        deps.adapter.requiresModelTransitionRestart?.({
          sessionId,
          fence: session.child.fence,
          executionOptions: submission.options
        }) === true,
      work: {
        ...input.retainedWork(sessionId, continuingId),
        // An open bot dispatch survives child restart and must not pin an idle worker to an outgrown account/login.
        hasOpenDispatch: () => false
      },
      launchPermission: async () => {
        const record = deps.store.getRecord(sessionId)
        return (
          structuredAgentSessionInputCompilerPermission(session?.journal, continuingId) ??
          (record ? structuredAgentSessionLaunchPermission(deps, record) : null)
        )
      },
      permissionRequiresAcquisition: (mode) =>
        structuredAgentSessionInputCompilerPermission(session?.journal, continuingId)
          ? true
          : (deps.adapter.permissionModeRequiresAcquisition?.(sessionId, mode) ??
            mode !== session?.child?.permissionMode),
      stopAgent: (sessionId, onlyIf) => {
        deps.store.requireWritableRecord(sessionId)
        return input.stopOutgrownAgent(sessionId, onlyIf)
      },
      launchAccountHome: async () => {
        const record = deps.store.getRecord(sessionId)
        return record ? ((await deps.launchAccountHome?.(record, 'identity')) ?? null) : null
      },
      launchLoginChanged: () =>
        (session?.child?.agyLoginGeneration !== undefined &&
          session.child.agyLoginGeneration !== currentAgyLoginGeneration()) ||
        (session?.child?.shieldIsolationGeneration !== undefined &&
          session.child.shieldIsolationGeneration !== currentShieldIsolationGeneration()),
      ...(launchTools ? { launchToolsChanged: () => launchTools.changed(sessionId) } : {}),
      logger: deps.logger,
      ...(committed && session
        ? {
            accountSwitch: {
              committed,
              // One attempt: provider writes that keep moving the journal leave the agent alone
              // rather than holding the chat's lane.
              currentWorkOnce: () =>
                readJournalSqlWorkAnswerOnce(
                  session.journal,
                  () => captureHostStructuredAgentSessionWork(workHost, sessionId, session.journal),
                  { kind: 'child-work' }
                )
            }
          }
        : {})
    })
  }
}

/** After an account switch: stop the chat's agent, under the chat's serialization, when it runs on
 *  another account than the committed selection and owes no work. A running delivery or a queued
 *  send leaves it to that send's handover, which replaces it as before. */
export function retireStructuredAgentSessionChildOnOtherAccount(
  sessionId: string,
  input: {
    sessions: ReadonlyMap<string, StructuredAgentSessionHostSession>
    serialize: <T>(sessionId: string, task: () => Promise<T>) => Promise<T>
    delivering: (sessionId: string) => boolean
    retire: StructuredAgentSessionOutgrownRetirement
    committed: () => boolean
  }
): Promise<void> {
  return input.serialize(sessionId, async () => {
    const session = input.sessions.get(sessionId)
    if (!session?.child || input.delivering(sessionId)) {
      return
    }
    const { submission } = await session.journal.reads.input({ kind: 'first-queued' })
    if (!submission) {
      await input.retire(sessionId, undefined, undefined, input.committed)
    }
  })
}

export function createShieldModeRetirement(input: {
  deps: StructuredAgentSessionHostDeps
  sessions: ReadonlyMap<string, StructuredAgentSessionHostSession>
  serialize: <T>(sessionId: string, task: () => Promise<T>) => Promise<T>
  delivering: (sessionId: string) => boolean
  retainedWork: (sessionId: string) => RetirementDeps['work']
  readStopping: StructuredAgentSessionClientDelivery['readStopping']
  stopOutgrownAgent: (sessionId: string, onlyIf?: () => boolean) => Promise<void>
}): (sessionId: string, committed: () => boolean) => Promise<ShieldModeReleaseOutcome> {
  return (sessionId, committed) =>
    retireStructuredAgentSessionChildOnShieldModeChange(sessionId, { ...input, committed })
}

/** After a Shield isolation mode switch: recycle an idle session child launched under a previous
 *  isolation generation. Busy or queued sessions return `deferred` and recycle before their next turn. */
export function retireStructuredAgentSessionChildOnShieldModeChange(
  sessionId: string,
  input: {
    deps: StructuredAgentSessionHostDeps
    sessions: ReadonlyMap<string, StructuredAgentSessionHostSession>
    serialize: <T>(sessionId: string, task: () => Promise<T>) => Promise<T>
    delivering: (sessionId: string) => boolean
    retainedWork: (sessionId: string) => RetirementDeps['work']
    readStopping: StructuredAgentSessionClientDelivery['readStopping']
    stopOutgrownAgent: (sessionId: string, onlyIf?: () => boolean) => Promise<void>
    committed: () => boolean
  }
): Promise<ShieldModeReleaseOutcome> {
  return input.serialize(sessionId, async () => {
    const session = (await input.readStopping(sessionId))
      ? undefined
      : input.sessions.get(sessionId)
    const child = session?.child
    if (
      !child ||
      child.shieldIsolationGeneration === undefined ||
      child.shieldIsolationGeneration === currentShieldIsolationGeneration()
    ) {
      return 'unchanged'
    }
    if (child.phase === 'starting' || child.close || input.delivering(sessionId)) {
      return 'deferred'
    }
    const { submission } = await session.journal.reads.input({ kind: 'first-queued' })
    if (submission) {
      return 'deferred'
    }
    let stopped = false
    const workHost = { store: input.deps.store, sessions: input.sessions }
    await stopIdleStructuredAgentSessionChild(sessionId, session, {
      committed: input.committed,
      work: {
        ...input.retainedWork(sessionId),
        hasOpenDispatch: () => false
      },
      currentWorkOnce: () =>
        readJournalSqlWorkAnswerOnce(
          session.journal,
          () => captureHostStructuredAgentSessionWork(workHost, sessionId, session.journal),
          { kind: 'child-work' }
        ),
      stopAgent: async (id, onlyIf) => {
        input.deps.store.requireWritableRecord(id)
        await input.stopOutgrownAgent(id, () => {
          const allowed = onlyIf()
          if (allowed) {
            stopped = true
          }
          return allowed
        })
      }
    })
    return stopped ? 'recycled' : 'deferred'
  })
}
