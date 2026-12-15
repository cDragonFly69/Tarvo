import type { AutomationRun } from '../../../shared/automations/history/automation-run'
import { planRunTerminalRetentionViaRust } from '../rust-automation-execution-client'

export const RUN_TERMINAL_GRACE_MS = 10 * 60_000
export const RUN_TERMINALS_KEPT_PER_AUTOMATION = 3

export type RunTerminalRetentionDeps = {
  listRuns: () => readonly AutomationRun[]
  /** Used, viewed, or unknown-use terminals belong to the user and must stay open. */
  terminalClientUse: (run: AutomationRun) => 'used' | 'unused' | 'unknown'
  /** True only while the pane holds this run's PTY and it has not exited. */
  runTerminalAlive: (run: AutomationRun) => boolean
  /** True while the workspace layout still binds the run's pane to its PTY, as a sleep does to resume. */
  runPaneKept: (run: AutomationRun) => boolean
  /** Require fresh proof that only an idle shell remains in the PTY. */
  shellAloneAtPrompt: (run: AutomationRun) => Promise<boolean>
  /** Close only this run's pane and PTY; preserve user-created splits. */
  closeRunTerminal: (run: AutomationRun) => Promise<boolean>
  runOwnsWorkspace: (run: AutomationRun) => boolean
  /** Preserve the resumable tab; return false if another terminal is live or sleep fails. */
  sleepRunWorkspace: (run: AutomationRun) => Promise<boolean>
  /** Clear terminal references while preserving status, error and output; keepPane clears only the PTY. */
  forgetRunTerminal: (run: AutomationRun, keepPane?: boolean) => Promise<void>
  /** Serialize retention with dispatch to protect reused panes. */
  inAutomationLane: <T>(automationId: string, operation: () => Promise<T>) => Promise<T>
  now?: () => number
}

export type RunTerminalRetention = {
  sweep: () => Promise<void>
  /** Release terminals before an update, bypassing grace and newest-run retention. */
  drain: () => Promise<number>
}

export function createRunTerminalRetention(deps: RunTerminalRetentionDeps): RunTerminalRetention {
  const now = deps.now ?? Date.now
  // Grace starts when the terminal first becomes a candidate.
  const firstSeenAt = new Map<string, number>()
  let sweeping: Promise<void> | null = null

  const forget = async (run: AutomationRun, keepPane = false): Promise<void> => {
    await deps.forgetRunTerminal(run, keepPane)
    firstSeenAt.delete(run.id)
  }

  const sweepAutomation = async (
    automationId: string,
    policy: { keep: number; graceMs: number }
  ): Promise<number> => {
    let releasedCount = 0
    const allRuns = deps.listRuns()
    const byId = new Map(allRuns.map((run) => [run.id, run]))
    const plan = await planRunTerminalRetentionViaRust({
      automationId,
      now: now(),
      keep: policy.keep,
      graceMs: policy.graceMs,
      runs: allRuns.map((run) => {
        const alive = deps.runTerminalAlive(run)
        return {
          id: run.id,
          automationId: run.automationId,
          status: run.status,
          dispatchedAt: run.dispatchedAt ?? null,
          startedAt: run.startedAt ?? null,
          createdAt: run.createdAt,
          terminalPaneKey: run.terminalPaneKey ?? null,
          terminalPtyId: run.terminalPtyId ?? null,
          firstSeenAt: firstSeenAt.get(run.id) ?? null,
          terminalAlive: alive,
          paneKept: alive ? false : deps.runPaneKept(run),
          clientUse: alive ? deps.terminalClientUse(run) : 'unknown',
          ownsWorkspace: alive && run.status === 'completed' ? deps.runOwnsWorkspace(run) : false
        }
      })
    })
    for (const record of plan.recordFirstSeen) {
      firstSeenAt.set(record.runId, record.seenAt)
    }
    for (const item of plan.actions) {
      const run = byId.get(item.runId)
      if (!run) {
        continue
      }
      try {
        if (item.action === 'forget_dead') {
          await forget(run, item.keepPane)
        } else if (item.action === 'sleep_workspace') {
          if (await deps.sleepRunWorkspace(run)) {
            firstSeenAt.delete(run.id)
            releasedCount += 1
          }
        } else if (item.action === 'close_and_forget') {
          if (await deps.closeRunTerminal(run)) {
            releasedCount += 1
          }
          await forget(run)
        } else if (item.action === 'probe_shell_then_close') {
          if (await deps.shellAloneAtPrompt(run)) {
            if (await deps.closeRunTerminal(run)) {
              releasedCount += 1
            }
            await forget(run)
          }
        }
      } catch (error) {
        console.error('[automations] could not close a run terminal:', error)
      }
    }
    return releasedCount
  }

  const sweepOnce = async (policy: { keep: number; graceMs: number }): Promise<number> => {
    let releasedCount = 0
    for (const automationId of new Set(deps.listRuns().map((run) => run.automationId))) {
      releasedCount += await deps.inAutomationLane(automationId, () =>
        sweepAutomation(automationId, policy)
      )
    }
    return releasedCount
  }

  const sweep = (): Promise<void> => {
    sweeping ??= sweepOnce({
      keep: RUN_TERMINALS_KEPT_PER_AUTOMATION,
      graceMs: RUN_TERMINAL_GRACE_MS
    })
      .then(() => {})
      .finally(() => {
        sweeping = null
      })
    return sweeping
  }

  const drain = async (): Promise<number> => {
    // Avoid closing a terminal twice during an active sweep.
    await sweeping?.catch(() => {})
    return sweepOnce({ keep: 0, graceMs: 0 })
  }

  return { sweep, drain }
}
