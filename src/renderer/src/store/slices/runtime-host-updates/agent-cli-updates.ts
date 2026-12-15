import type { StateCreator } from 'zustand'
import type { AppState } from '../../types'
import { runtimeStatusSubscriptionsFor } from '../runtime-status/views/runtime-status-subscriptions'
import {
  AGENT_CLI_UPDATE_AGENTS,
  AGENT_CLI_UPDATE_RUNTIME_CAPABILITY,
  type AgentCliInventoryEntry,
  type AgentCliUpdate,
  type AgentCliUpdateAgent,
  type AgentCliUpdateRunResult
} from '../../../../../shared/agent-launch/installation/agent-cli-update'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { lastVerifiedRuntimeStatus } from '../../../../../shared/remote-runtime/host-status/runtime-host-status'
import { withTimeout } from '../../../../../shared/concurrency/promise-timeout-fallback'
import { PrioritySemaphore } from '../../../../../shared/concurrency/priority-semaphore'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { subscribeRuntimeRpc } from '@/runtime/rpc/subscriptions/runtime-rpc-subscribe'
import { sameAgentCliInstalled, sameAgentCliUpdates } from './agent-cli-update-equality'
import { notifyAgentCliUpdateResult } from './agent-cli-update-toast-feedback'

// Above the host's ten-minute updater limit plus its waits before and after; a later answer still settles the row.
const RUN_TIMEOUT_MS = 12 * 60_000
// Chat starts come in bursts; one ask per host in this window is enough.
const CHECK_INTERVAL_MS = 10 * 60_000
// Opening the update list checks sooner; a CLI updated in a terminal sends no finish event.
const OPEN_CHECK_INTERVAL_MS = 10_000
// The host runs three --version probes (5s cap each, some read twice) at a time; 17 agents plus
// release lookups can approach a minute.
const CHECK_TIMEOUT_MS = 2 * 60_000

export type AgentCliUpdateRun =
  /** Waiting for one of the host's few update slots. */
  | { phase: 'queued' }
  | { phase: 'running'; percent?: number; stage?: string }
  | {
      phase: 'failed'
      /** Capped by the host, so the failure dialog can show all of it. */
      output: string
      /** What Tavro ran; absent when nothing ran. */
      command?: string
      finishedAt: number
    }

/** One host's answer about the user's own agent CLIs, and the updates run there from this window. */
export type AgentCliUpdateHost = {
  updates: readonly AgentCliUpdate[]
  installed?: readonly AgentCliInventoryEntry[]
  runs: Partial<Record<AgentCliUpdateAgent, AgentCliUpdateRun>>
  restartRequiredAgents?: readonly AgentCliUpdateAgent[]
}

/** '' is this computer; otherwise the paired server's environment id. */
export function agentCliUpdateHostKey(target: RuntimeClientTarget): string {
  return target.kind === 'local' ? '' : target.environmentId
}

export function agentCliUpdateHostTarget(key: string): RuntimeClientTarget {
  return key === '' ? { kind: 'local' } : { kind: 'environment', environmentId: key }
}

const EMPTY_HOST: AgentCliUpdateHost = { updates: [], runs: {} }
const LOCAL_TARGET = { kind: 'local' } as const
const checks = new Map<string, Promise<void>>()
const checkedAt = new Map<string, number>()
// Each update installs a whole CLI (often through npm); dozens at once would swamp the host.
const UPDATES_AT_ONCE = 3
// Whether this window follows this computer's finished updates; paired hosts announce them as client events.
let followsLocal = false
// Hosts with a re-check already waiting on an answer in flight; more finished updates join it.
const rechecking = new Set<string>()

export type AgentCliUpdatesSlice = {
  agentCliUpdates: ReadonlyMap<string, AgentCliUpdateHost>
  agentCliUpdateCenterOpen: boolean
  setAgentCliUpdateCenterOpen: (open: boolean) => void
  /** Asks the host which of the user's own CLIs are behind; the host caches its answer. */
  checkAgentCliUpdates: (target: RuntimeClientTarget) => Promise<void>
  /** Checks again now, after any answer already on its way, e.g. once an update finished on the host. */
  recheckAgentCliUpdates: (target: RuntimeClientTarget) => void
  /** Checks as `checkAgentCliUpdates` does, but past a much shorter interval, when the user opens the list. */
  checkAgentCliUpdatesOnOpen: (target: RuntimeClientTarget) => Promise<void>
  /** Always runs a fresh check immediately when the user clicks "Check for updates"; rejects on failure. */
  forceCheckAgentCliUpdates: (target: RuntimeClientTarget) => Promise<void>
  /** Drops the answers of paired hosts that were removed or re-paired; a disconnected host keeps its own. */
  forgetAgentCliUpdateHosts: (environmentIds: readonly string[]) => void
  /** Resolves true once the host reports the CLI current. */
  runAgentCliUpdate: (target: RuntimeClientTarget, agent: AgentCliUpdateAgent) => Promise<boolean>
}

export const createAgentCliUpdatesSlice: StateCreator<AppState, [], [], AgentCliUpdatesSlice> = (
  set,
  get,
  store
) => {
  const writeHost = (key: string, write: (host: AgentCliUpdateHost) => AgentCliUpdateHost) =>
    set((state) => {
      // A run result from a removed host must not list it again.
      if (state.removedRuntimeEnvironmentIds.has(key)) {
        return state
      }
      const next = new Map(state.agentCliUpdates)
      next.set(key, write(state.agentCliUpdates.get(key) ?? EMPTY_HOST))
      return { agentCliUpdates: next }
    })
  const updateSlotsByHost = new Map<string, PrioritySemaphore>()
  const updateSlots = (key: string): PrioritySemaphore => {
    let slots = updateSlotsByHost.get(key)
    if (!slots) {
      slots = new PrioritySemaphore(UPDATES_AT_ONCE)
      updateSlotsByHost.set(key, slots)
    }
    return slots
  }
  const writeRun = (key: string, agent: AgentCliUpdateAgent, run: AgentCliUpdateRun) =>
    writeHost(key, (host) => ({ ...host, runs: { ...host.runs, [agent]: run } }))
  /** Records a run's answer; returns the failed run it wrote, or null when the update landed. */
  const settleRun = (
    key: string,
    agent: AgentCliUpdateAgent,
    result: AgentCliUpdateRunResult
  ): AgentCliUpdateRun | null => {
    if (!result.ok) {
      const failed: AgentCliUpdateRun = {
        phase: 'failed',
        output: result.output,
        ...(result.command ? { command: result.command } : {}),
        finishedAt: Date.now()
      }
      writeRun(key, agent, failed)
      return failed
    }
    writeHost(key, (host) => {
      const runs = { ...host.runs }
      delete runs[agent]
      const prevRestart = host.restartRequiredAgents ?? []
      const restartRequiredAgents =
        result.restartRequired && !prevRestart.includes(agent)
          ? [...prevRestart, agent]
          : prevRestart
      return {
        ...host,
        updates: host.updates.filter((update) => update.agent !== agent),
        runs,
        ...(restartRequiredAgents.length > 0 ? { restartRequiredAgents } : {})
      }
    })
    return null
  }
  const hostAnswers = (target: RuntimeClientTarget): boolean =>
    target.kind === 'local' ||
    lastVerifiedRuntimeStatus(
      runtimeStatusSubscriptionsFor(store).readStatuses().get(target.environmentId)
    )?.capabilities?.includes(AGENT_CLI_UPDATE_RUNTIME_CAPABILITY) === true
  // An update run from any window re-checks here at once, so this window drops its older answer.
  const followLocal = (): void => {
    if (followsLocal) {
      return
    }
    followsLocal = true
    const lose = (): void => {
      followsLocal = false
    }
    subscribeRuntimeRpc(LOCAL_TARGET, 'agentCliUpdate.subscribe', null, {
      onEvent: (result) => {
        if (
          typeof result !== 'object' ||
          result === null ||
          !('agent' in result) ||
          !result.agent
        ) {
          return
        }
        if ('type' in result && result.type === 'progress' && 'percent' in result) {
          // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: agentCliUpdate.subscribe progress events carry a validated AgentCliUpdateAgent id.
          const agent = result.agent as AgentCliUpdateAgent
          const percent = typeof result.percent === 'number' ? result.percent : undefined
          const stage =
            'stage' in result && typeof result.stage === 'string' ? result.stage : undefined
          const currentRun = get().agentCliUpdates.get('')?.runs[agent]
          if (currentRun?.phase === 'running' && percent !== undefined) {
            writeRun('', agent, { phase: 'running', percent, ...(stage ? { stage } : {}) })
          }
          return
        }
        get().recheckAgentCliUpdates(LOCAL_TARGET)
      },
      onError: lose,
      onClose: lose
    }).catch(lose)
  }
  const checkPastInterval = (
    target: RuntimeClientTarget,
    interval: number,
    propagateFailure = false
  ): Promise<void> => {
    const key = agentCliUpdateHostKey(target)
    const last = checkedAt.get(key)
    const settle = (promise: Promise<void>): Promise<void> =>
      propagateFailure ? promise : promise.catch(() => {})
    if (!hostAnswers(target)) {
      const inFlight = checks.get(key)
      return inFlight ? settle(inFlight) : Promise.resolve()
    }
    if (target.kind === 'local') {
      followLocal()
    }
    if (last !== undefined && Date.now() - last < interval) {
      const inFlight = checks.get(key)
      return inFlight ? settle(inFlight) : Promise.resolve()
    }
    let check = checks.get(key)
    if (!check) {
      checkedAt.set(key, Date.now())
      // A host forgotten meanwhile (removed or re-paired) must not get this answer or its failure.
      const current = (): boolean => checks.get(key) === check
      check = callRuntimeRpc<{
        updates: AgentCliUpdate[]
        installed?: AgentCliInventoryEntry[]
      }>(
        target,
        'agentCliUpdate.check',
        { agents: AGENT_CLI_UPDATE_AGENTS },
        { timeoutMs: CHECK_TIMEOUT_MS }
      )
        .then(({ updates, installed }) => {
          const existing = get().agentCliUpdates.get(key)
          const nextInstalled = installed ?? existing?.installed
          const updatesChanged = !sameAgentCliUpdates(existing?.updates ?? [], updates)
          const installedChanged =
            nextInstalled !== undefined &&
            !sameAgentCliInstalled(existing?.installed ?? [], nextInstalled)
          // An unchanged answer leaves the store alone, so the status bar doesn't re-render.
          if (current() && (updatesChanged || installedChanged)) {
            writeHost(key, (host) => ({
              ...host,
              updates,
              ...(nextInstalled !== undefined ? { installed: nextInstalled } : {})
            }))
          }
        })
        .catch((error: unknown) => {
          // Still asked (so rechecks apply), but a failure must not hold off the next ask for the interval.
          if (current()) {
            checkedAt.set(key, 0)
          }
          console.warn('[agent-cli-update] check failed:', error)
          // Silent polling swallows this via settle(); explicit force checks observe the rejection.
          throw error
        })
        .finally(() => {
          if (current()) {
            checks.delete(key)
          }
        })
      checks.set(key, check)
    }
    return settle(check)
  }

  return {
    agentCliUpdates: new Map(),
    agentCliUpdateCenterOpen: false,
    setAgentCliUpdateCenterOpen: (open) => set({ agentCliUpdateCenterOpen: open }),

    checkAgentCliUpdates: (target) => checkPastInterval(target, CHECK_INTERVAL_MS),

    checkAgentCliUpdatesOnOpen: (target) => checkPastInterval(target, OPEN_CHECK_INTERVAL_MS),

    forceCheckAgentCliUpdates: (target) => checkPastInterval(target, 0, true),

    forgetAgentCliUpdateHosts: (environmentIds) => {
      environmentIds.forEach((id) => {
        checkedAt.delete(id)
        checks.delete(id)
      })
      set((state) => {
        const next = new Map(state.agentCliUpdates)
        environmentIds.forEach((id) => next.delete(id))
        return next.size === state.agentCliUpdates.size ? state : { agentCliUpdates: next }
      })
    },

    recheckAgentCliUpdates: (target) => {
      const key = agentCliUpdateHostKey(target)
      // Only a host this window has asked before; an answer still on its way may predate the update.
      if (!checkedAt.has(key) || rechecking.has(key)) {
        return
      }
      rechecking.add(key)
      void (checks.get(key) ?? Promise.resolve())
        .catch(() => {})
        .then(() => {
          rechecking.delete(key)
          // Past the interval, so this checks now, while the host stays one this window asked.
          checkedAt.set(key, 0)
          return get().checkAgentCliUpdates(target)
        })
    },

    runAgentCliUpdate: async (target, agent) => {
      const key = agentCliUpdateHostKey(target)
      const phase = get().agentCliUpdates.get(key)?.runs[agent]?.phase
      if (phase === 'running' || phase === 'queued') {
        return false
      }
      writeRun(key, agent, { phase: 'queued' })
      const release = await updateSlots(key).acquire(0)
      writeRun(key, agent, { phase: 'running', percent: 5, stage: 'checking' })
      const timedOut: AgentCliUpdateRunResult = {
        ok: false,
        output: `The update did not finish within ${RUN_TIMEOUT_MS / 60_000} minutes.`
      }
      const call = callRuntimeRpc<AgentCliUpdateRunResult>(
        target,
        'agentCliUpdate.run',
        { agent },
        { timeoutMs: RUN_TIMEOUT_MS }
      ).catch((error: unknown): AgentCliUpdateRunResult => ({
        ok: false,
        output: error instanceof Error ? error.message : String(error)
      }))
      // Local calls ignore timeoutMs, so an updater that never exits would leave the row running for good.
      const result = await withTimeout(call, RUN_TIMEOUT_MS, timedOut).finally(release)
      const settled = settleRun(key, agent, result)
      notifyAgentCliUpdateResult(target, agent, result)
      if (result === timedOut && settled) {
        // A late answer still decides the row, unless a newer run has replaced it.
        void call.then((late) => {
          if (get().agentCliUpdates.get(key)?.runs[agent] === settled) {
            settleRun(key, agent, late)
          }
        })
      }
      return result.ok
    }
  }
}
