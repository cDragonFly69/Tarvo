import type { AutomationRun } from '../../../shared/automations/history/automation-run'
import { evaluateRetainedRunSweepViaRust } from '../rust-automation-execution-client'

const RETRY_INTERVAL_MS = 2_000
/** Allow restored panes and SSH/WSL PTYs to reattach after surface readiness. */
const SURFACE_SETTLE_MS = 2 * 60 * 1000

export type RetainedRunReconcilerDeps = {
  /** Return false until a watcher can attach. */
  attach: (run: AutomationRun) => boolean
  stillRetained: (run: AutomationRun) => boolean
  strand: (run: AutomationRun) => void
}

/** Pane lookup failures prove loss only after the surface is ready and its grace expires. */
export class RetainedRunReconciler {
  private readonly deps: RetainedRunReconcilerDeps
  private readonly pending = new Map<string, AutomationRun>()
  private timer: ReturnType<typeof setInterval> | null = null
  private surfaceReadyAt: number | null = null
  private disposed = false

  constructor(deps: RetainedRunReconcilerDeps) {
    this.deps = deps
  }

  reconcile(runs: readonly AutomationRun[]): void {
    if (this.disposed) {
      return
    }
    for (const run of runs) {
      if (!this.deps.attach(run)) {
        this.pending.set(run.id, run)
      }
    }
    this.sweep()
  }

  trackPending(runs: readonly AutomationRun[]): void {
    if (this.disposed) {
      return
    }
    for (const run of runs) {
      this.pending.set(run.id, run)
    }
  }

  async sweepViaRust(): Promise<void> {
    if (this.disposed || this.pending.size === 0) {
      this.disarm()
      return
    }
    const snapshot = [...this.pending.values()]
    const pendingRuns = snapshot.map((run) => {
      const stillRetained = this.deps.stillRetained(run)
      const attached = stillRetained ? this.deps.attach(run) : false
      return {
        id: run.id,
        status: run.status,
        stillRetained,
        attached
      }
    })
    const decision = await evaluateRetainedRunSweepViaRust({
      pendingRuns,
      surfaceReadyAt: this.surfaceReadyAt,
      now: Date.now(),
      surfaceSettleMs: SURFACE_SETTLE_MS
    })
    if (this.disposed) {
      return
    }
    const byId = new Map(snapshot.map((run) => [run.id, run]))
    for (const action of decision.actions) {
      if (action.action === 'drop_settled' || action.action === 'drop_attached') {
        this.pending.delete(action.runId)
      } else if (action.action === 'strand') {
        this.pending.delete(action.runId)
        const run = byId.get(action.runId)
        if (run) {
          this.deps.strand(run)
        }
      }
    }
    if (decision.keepArmed && this.pending.size > 0) {
      this.arm()
    } else {
      this.disarm()
    }
  }

  markSurfaceReady(): void {
    if (this.disposed) {
      return
    }
    this.surfaceReadyAt ??= Date.now()
    this.sweep()
  }

  dispose(): void {
    this.disposed = true
    this.pending.clear()
    this.disarm()
  }

  private sweep(): void {
    const strandAt = this.surfaceReadyAt === null ? null : this.surfaceReadyAt + SURFACE_SETTLE_MS
    for (const [runId, run] of this.pending) {
      if (!this.deps.stillRetained(run) || this.deps.attach(run)) {
        this.pending.delete(runId)
        continue
      }
      if (strandAt !== null && Date.now() >= strandAt) {
        this.pending.delete(runId)
        this.deps.strand(run)
      }
    }
    if (this.pending.size === 0) {
      this.disarm()
      return
    }
    this.arm()
  }

  private arm(): void {
    if (this.timer || this.disposed) {
      return
    }
    const timer = setInterval(() => {
      void this.sweepViaRust().catch((error: unknown) => {
        console.error('[automations] retained run sweep via Rust failed:', error)
      })
    }, RETRY_INTERVAL_MS)
    ;(timer as { unref?: () => void }).unref?.()
    this.timer = timer
  }

  private disarm(): void {
    if (!this.timer) {
      return
    }
    clearInterval(this.timer)
    this.timer = null
  }
}
