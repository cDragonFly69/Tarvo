// Bounded, on-demand background prewarm for idle structured chats when a user focuses or types.
// Reuses the host's normal start flight (with full Shield, proxy, and account-pinning enforcement)
// so pressing Enter joins the already-running or already-ready child instead of paying 3-4s cold start.

import type { StructuredAgentSessionAttachContext } from '../acquisition/structured-agent-session-attach-context'
import { captureStructuredExecutionOptions } from '../options/structured-agent-session-execution-options'
import { claimOperationStart } from './structured-agent-session-agent-start'

export const MAX_PREWARM_LIVE_CHILDREN = 6
export const MAX_CONCURRENT_PREWARMS = 2
export const PREWARM_FAILURE_COOLDOWN_MS = 60_000

export type StructuredAgentSessionPrewarmOutcome =
  | { status: 'started' }
  | { status: 'already-warm' }
  | { status: 'in-flight' }
  | {
      status: 'skipped'
      reason: 'disposed' | 'cooldown' | 'busy' | 'capacity' | 'ineligible'
    }

export type StructuredAgentSessionPrewarmerDeps = {
  attachContext: () => StructuredAgentSessionAttachContext
  serialize: <T>(sessionId: string, task: () => Promise<T>) => Promise<T>
  trackStart: <T>(start: Promise<T>) => Promise<T>
  isDisposed: () => boolean
  now: () => number
  maxLiveChildren?: number
  maxConcurrentPrewarms?: number
  failureCooldownMs?: number
}

export type StructuredAgentSessionPrewarmer = {
  cancelDraft: (sessionId: string) => Promise<void>
  prewarm: (
    sessionId: string,
    options?: Readonly<Record<string, string>>
  ) => Promise<StructuredAgentSessionPrewarmOutcome>
  inFlightCount: () => number
}

export function createStructuredAgentSessionPrewarmerForHost(
  collaborators: () => {
    tasks: { trackAttach: <T>(start: Promise<T>) => Promise<T> }
    lifetime: { isDisposed: () => boolean }
    serialize: <T>(sessionId: string, task: () => Promise<T>) => Promise<T>
  },
  attachContext: () => StructuredAgentSessionAttachContext,
  now: () => number
): StructuredAgentSessionPrewarmer {
  return createStructuredAgentSessionPrewarmer({
    attachContext,
    serialize: (id, task) => collaborators().serialize(id, task),
    trackStart: (start) => collaborators().tasks.trackAttach(start),
    isDisposed: () => collaborators().lifetime.isDisposed(),
    now
  })
}

export function createStructuredAgentSessionPrewarmer(
  deps: StructuredAgentSessionPrewarmerDeps
): StructuredAgentSessionPrewarmer {
  const maxLiveChildren = deps.maxLiveChildren ?? MAX_PREWARM_LIVE_CHILDREN
  const maxConcurrentPrewarms = deps.maxConcurrentPrewarms ?? MAX_CONCURRENT_PREWARMS
  const failureCooldownMs = deps.failureCooldownMs ?? PREWARM_FAILURE_COOLDOWN_MS
  const inFlight = new Set<string>()
  const failedAt = new Map<string, number>()

  const liveChildCount = (context: StructuredAgentSessionAttachContext): number => {
    let count = 0
    for (const session of context.sessions.values()) {
      if (session.child && !session.child.close) {
        count += 1
      }
    }
    return count
  }

  return {
    inFlightCount: () => inFlight.size,
    cancelDraft: async (id) => {
      failedAt.delete(id)
      const { startFlights } = deps.attachContext().runtimeState
      const flight = startFlights.get(id)
      if (flight && inFlight.has(id)) {
        flight.abort()
        await flight.outcome
      }
    },
    prewarm: async (
      sessionId: string,
      options?: Readonly<Record<string, string>>
    ): Promise<StructuredAgentSessionPrewarmOutcome> => {
      if (deps.isDisposed()) {
        return { status: 'skipped', reason: 'disposed' }
      }
      if (inFlight.has(sessionId)) {
        return { status: 'in-flight' }
      }
      const lastFailure = failedAt.get(sessionId)
      if (lastFailure !== undefined && deps.now() - lastFailure < failureCooldownMs) {
        return { status: 'skipped', reason: 'cooldown' }
      }
      if (inFlight.size >= maxConcurrentPrewarms) {
        return { status: 'skipped', reason: 'busy' }
      }

      const context = deps.attachContext()
      const existing = context.sessions.get(sessionId)
      if (existing?.child && !existing.child.close) {
        return { status: 'already-warm' }
      }
      if (context.runtimeState.startFlights.get(sessionId)) {
        return { status: 'in-flight' }
      }
      if (liveChildCount(context) >= maxLiveChildren) {
        return { status: 'skipped', reason: 'capacity' }
      }

      const record = context.deps.store.getRecord(sessionId)
      if (!record || record.sleptAt != null) {
        return { status: 'skipped', reason: 'ineligible' }
      }

      inFlight.add(sessionId)
      let startedOutcome: Promise<{ ok: boolean; aborted?: true }> | null = null
      try {
        const result = await deps.serialize(sessionId, async () => {
          if (deps.isDisposed()) {
            return { status: 'skipped', reason: 'disposed' } as const
          }
          const current = context.sessions.get(sessionId)
          if (current?.child && !current.child.close) {
            return { status: 'already-warm' } as const
          }
          if (context.runtimeState.startFlights.get(sessionId)) {
            return { status: 'in-flight' } as const
          }
          if (liveChildCount(context) >= maxLiveChildren) {
            return { status: 'skipped', reason: 'capacity' } as const
          }
          const latestRecord = context.deps.store.getRecord(sessionId)
          if (
            !latestRecord ||
            latestRecord.sleptAt != null ||
            latestRecord.provider !== record.provider
          ) {
            return { status: 'skipped', reason: 'ineligible' } as const
          }
          let startupOptions: Readonly<Record<string, string>> | undefined
          if (context.deps.agents) {
            const captured = captureStructuredExecutionOptions(
              {
                agents: context.deps.agents,
                agent: latestRecord.provider,
                ...(latestRecord.options ? { persistedOptions: latestRecord.options } : {}),
                ...(latestRecord.ccSwitch ? { ccSwitchRoute: latestRecord.ccSwitch.route } : {})
              },
              options
            )
            if ('refusal' in captured) {
              return { status: 'skipped', reason: 'ineligible' } as const
            }
            startupOptions = Object.keys(captured.options).length > 0 ? captured.options : undefined
          } else {
            const merged = { ...latestRecord.options, ...options }
            startupOptions = Object.keys(merged).length > 0 ? merged : undefined
          }
          const claim = await claimOperationStart(
            context,
            sessionId,
            'trusted-local:prewarm',
            startupOptions
          )
          if (current && latestRecord.providerHandleChain?.length === 0) {
            current.prewarmedDraft = true
          }
          startedOutcome = claim.outcome
          return { status: 'started' } as const
        })
        if (result.status !== 'started' || !startedOutcome) {
          inFlight.delete(sessionId)
          return result
        }
        const tracked: Promise<{ ok: boolean; aborted?: true }> = startedOutcome
        void deps
          .trackStart(tracked)
          .then(
            (outcome) => {
              if (!outcome.ok && !outcome.aborted) {
                failedAt.set(sessionId, deps.now())
              } else if (outcome.ok) {
                failedAt.delete(sessionId)
              }
            },
            () => {
              failedAt.set(sessionId, deps.now())
            }
          )
          .finally(() => {
            inFlight.delete(sessionId)
          })
        return result
      } catch {
        inFlight.delete(sessionId)
        failedAt.set(sessionId, deps.now())
        return { status: 'skipped', reason: 'ineligible' }
      }
    }
  }
}
