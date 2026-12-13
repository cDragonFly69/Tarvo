import {
  DEFAULT_SPAWN_ADMISSION_LIMITS,
  TERMINAL_SPAWN_REFUSED_MESSAGE,
  type AutomaticWorkMode,
  type HostPressureLevel,
  type SpawnAdmissionLimits,
  type SpawnCharge,
  type SpawnRequestFacts
} from '../../../shared/terminal/pty/admission/spawn-admission-contract'
import type { HostTerminalUsage } from '../../../shared/terminal/runtime-policy/terminal-limit-policy'
import { NO_OTHER_AUTOMATIC_WORK } from '../../../shared/terminal/pty/admission/host-automatic-work-budget'
import type { RustAdmissionClient } from '../../rust-runtime/rust-admission-client'
import { DEFAULT_MAX_HOST_TERMINALS, type HostTerminalLedger } from './host-terminal-ledger'
import { TerminalSpawnDeferredError } from './terminal-spawn-deferred-error'
import { hostTerminalCapRefusal } from './terminal-spawn-host-share'
import type { TerminalSpawnAdmissionMode } from './terminal-spawn-admission-mode'
import type { TerminalSpawnGateSnapshot, TerminalSpawnLease } from './terminal-spawn-gate'
import { TerminalSpawnWaiters } from './terminal-spawn-waiters'

export type RustTerminalSpawnGateOptions = {
  gateId: string
  mode?: TerminalSpawnAdmissionMode
  limits?: SpawnAdmissionLimits
  maxTerminals?: number
  now?: () => number
  pressure?: () => HostPressureLevel
  automaticWorkMode?: () => AutomaticWorkMode
  armAutomaticWork?: () => void
  resolveMaximum?: () => number
  hostTerminals?: HostTerminalLedger
  log?: (event: string, details: Record<string, unknown>) => void
}

export class RustTerminalSpawnGate {
  private readonly mode: TerminalSpawnAdmissionMode
  private readonly limits: SpawnAdmissionLimits
  private readonly maxTerminals: number
  private readonly now: () => number
  private readonly pressure: () => HostPressureLevel
  private readonly automaticWorkMode: () => AutomaticWorkMode
  private readonly waiters: TerminalSpawnWaiters
  private initialized = false

  constructor(
    private readonly client: RustAdmissionClient,
    private readonly options: RustTerminalSpawnGateOptions
  ) {
    this.mode = options.mode ?? 'observe'
    this.limits = options.limits ?? DEFAULT_SPAWN_ADMISSION_LIMITS
    this.maxTerminals =
      options.maxTerminals ?? options.hostTerminals?.maxTerminals ?? DEFAULT_MAX_HOST_TERMINALS
    this.now = options.now ?? Date.now
    this.pressure = options.pressure ?? (() => 'unknown')
    this.automaticWorkMode = options.automaticWorkMode ?? (() => ({ kind: 'normal' }))
    this.waiters = new TerminalSpawnWaiters(this.now)
  }

  private async ensureCreated(): Promise<void> {
    if (this.initialized) {
      return
    }
    await this.client.gateCreate(this.options.gateId, this.mode, {
      limits: this.limits,
      maxTerminals: this.maxTerminals,
      nowMs: this.now()
    })
    this.initialized = true
  }

  async admit(
    facts: SpawnRequestFacts,
    cancel?: { signal: AbortSignal; error: () => Error }
  ): Promise<TerminalSpawnLease> {
    await this.ensureCreated()
    let alreadyWaited = false

    while (true) {
      if (cancel?.signal.aborted) {
        throw cancel.error()
      }
      const now = this.now()
      const others = this.options.hostTerminals?.readOthers() ?? {
        terminals: 0,
        automatic: NO_OTHER_AUTOMATIC_WORK
      }
      const maximum = this.options.resolveMaximum?.() ?? this.maxTerminals
      const outcome = await this.client.gateAttempt(this.options.gateId, {
        facts,
        pressure: this.pressure(),
        mode: this.automaticWorkMode(),
        othersTerminals: others.terminals,
        othersAutomatic: others.automatic,
        alreadyWaited,
        maxOverride: maximum,
        waitingCount: this.waiters.size,
        nowMs: now
      })

      if (outcome.kind === 'lease') {
        if (outcome.armAutomaticWork) {
          this.options.armAutomaticWork?.()
        }
        return this.createLease(outcome.leaseId, outcome.charge)
      }
      if (outcome.kind === 'defer') {
        throw new TerminalSpawnDeferredError(outcome.reason)
      }
      if (outcome.kind === 'refuse_pressure') {
        throw new Error(TERMINAL_SPAWN_REFUSED_MESSAGE)
      }
      if (outcome.kind === 'refuse_host_cap') {
        try {
          this.options.log?.('host-terminal-cap-reached', {
            charge: outcome.charge,
            inUse: outcome.inUse,
            maxTerminals: outcome.limit
          })
        } catch {
          // Diagnostics must never change the refusal.
        }
        throw hostTerminalCapRefusal(facts, outcome.charge, {
          inUse: outcome.inUse,
          limit: outcome.limit
        })
      }

      const untilMs = outcome.untilMs ?? Infinity
      await this.waiters.waitForChange(untilMs, cancel?.signal)
      alreadyWaited = true
    }
  }

  onPressureChanged(): void {
    this.waiters.wakeAll()
  }

  async onSessionExit(sessionId: string): Promise<void> {
    await this.ensureCreated()
    const changed = await this.client.gateOnSessionExit(this.options.gateId, sessionId)
    if (changed) {
      this.waiters.wakeAll()
    }
  }

  async hostTerminalUsage(): Promise<HostTerminalUsage> {
    await this.ensureCreated()
    const maxOverride = this.options.resolveMaximum?.()
    return this.client.gateHostUsage(this.options.gateId, maxOverride)
  }

  async snapshot(): Promise<TerminalSpawnGateSnapshot> {
    await this.ensureCreated()
    return this.client.gateSnapshot(this.options.gateId, this.waiters.size)
  }

  async hasRecentAutomaticWork(): Promise<boolean> {
    await this.ensureCreated()
    return this.client.gateHasRecentAutomaticWork(this.options.gateId, this.now())
  }

  async dispose(): Promise<void> {
    if (!this.initialized) {
      return
    }
    this.initialized = false
    await this.client.gateDestroy(this.options.gateId)
  }

  private createLease(leaseId: string, charge: SpawnCharge): TerminalSpawnLease {
    let settled = false
    return {
      charge,
      commit: (sessionId: string, isAlive: boolean) => {
        if (settled) {
          return
        }
        settled = true
        void this.client.gateCommit(this.options.gateId, leaseId, sessionId, isAlive).then(() => {
          this.waiters.wakeAll()
        })
      },
      abandon: () => {
        if (settled) {
          return
        }
        settled = true
        void this.client.gateAbandon(this.options.gateId, leaseId).then(() => {
          this.waiters.wakeAll()
        })
      }
    }
  }
}
