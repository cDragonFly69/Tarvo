import { randomUUID } from 'node:crypto'
import type { LoginPreflightOutcome } from '../../providers/shell-launch/macos/login-session-pty-probe'
import type { DaemonFileLog } from '../observability/daemon-file-log'
import type { SystemResolverHealth } from '../protocol/daemon-rpc-contract'
import {
  createLoginSessionWatchClock,
  type LoginSessionWatchClock
} from './login-session-watch-clock'
import type { LoginSessionWatchTiming } from './login-session-watch-timing'
import {
  createRustDaemonLifecycleClient,
  type RustDaemonLifecycleClient,
  type RustLoginSessionWatchDecision,
  type RustProcessCeilingParse
} from '../../rust-runtime/rust-daemon-lifecycle-client'

export async function daemonScopeUnitNameViaRust(
  client: RustDaemonLifecycleClient,
  launchNonce: string
): Promise<string> {
  return client.cgroupScopeUnitName(launchNonce)
}

export async function terminalSliceNameViaRust(
  client: RustDaemonLifecycleClient,
  launchId: string
): Promise<string> {
  return client.terminalSliceName(launchId)
}

export async function cgroupIsInsideUserManagerViaRust(
  client: RustDaemonLifecycleClient,
  cgroupContents: string,
  uid: number
): Promise<boolean> {
  return client.cgroupCheckUserManager(cgroupContents, uid)
}

export async function checkScopeUnitOwnershipViaRust(
  client: RustDaemonLifecycleClient,
  cgroupContents: string,
  unit: string
): Promise<boolean> {
  return client.cgroupCheckScopeOwnership(cgroupContents, unit)
}

export async function parsePtyProcessCeilingViaRust(
  client: RustDaemonLifecycleClient,
  raw?: string
): Promise<RustProcessCeilingParse> {
  return client.parseProcessCeiling(raw)
}

export type RustMacosLoginSessionDeathWatchOptions = {
  probeLoginSession: (signal?: AbortSignal) => Promise<LoginPreflightOutcome | null>
  readResolverHealth: (signal?: AbortSignal) => Promise<SystemResolverHealth>
  onRetire: (details: {
    cause: 'pam-rejections'
    rejections: number
    resolverHealth: SystemResolverHealth
  }) => void
  log: DaemonFileLog
  clock?: LoginSessionWatchClock
  timing?: Partial<LoginSessionWatchTiming>
  client?: RustDaemonLifecycleClient
  executable?: string
  watchId?: string
}

/**
 * macOS login-session death watch driven by the deterministic state machine in
 * `tavro-rust runtime-daemon-lifecycle`.
 */
export class RustMacosLoginSessionDeathWatch {
  private readonly client: RustDaemonLifecycleClient
  private readonly ownsClient: boolean
  private readonly watchId: string
  private readonly clock: LoginSessionWatchClock
  private readonly timing?: Partial<LoginSessionWatchTiming>
  private initialized = false
  private stopped = false
  private scheduledProbeTimer: unknown = null
  private ptyExitDebounceTimer: unknown = null
  private probeAbortController: AbortController | null = null

  constructor(private readonly options: RustMacosLoginSessionDeathWatchOptions) {
    this.ownsClient = !options.client
    this.client =
      options.client ??
      createRustDaemonLifecycleClient(
        options.executable ? { executable: options.executable } : undefined
      )
    this.watchId = options.watchId ?? `login-watch-${randomUUID()}`
    this.clock = options.clock ?? createLoginSessionWatchClock()
    this.timing = options.timing
  }

  async start(): Promise<void> {
    if (this.stopped) {
      return
    }
    await this.ensureInitialized()
    const decisions = await this.client.loginWatchStep(this.watchId, {
      kind: 'start',
      nowMs: this.clock.now()
    })
    await this.applyDecisions(decisions)
  }

  async notifyPtyExit(): Promise<void> {
    if (this.stopped) {
      return
    }
    await this.ensureInitialized()
    const decisions = await this.client.loginWatchStep(this.watchId, {
      kind: 'pty_exit',
      nowMs: this.clock.now()
    })
    await this.applyDecisions(decisions)
  }

  async notifyClientActivity(): Promise<void> {
    if (this.stopped) {
      return
    }
    await this.ensureInitialized()
    const decisions = await this.client.loginWatchStep(this.watchId, {
      kind: 'client_activity',
      nowMs: this.clock.now()
    })
    await this.applyDecisions(decisions)
  }

  async stop(): Promise<void> {
    if (this.stopped) {
      return
    }
    this.stopped = true
    this.probeAbortController?.abort()
    this.probeAbortController = null
    if (this.scheduledProbeTimer !== null) {
      this.clock.clearTimeout(this.scheduledProbeTimer)
      this.scheduledProbeTimer = null
    }
    if (this.ptyExitDebounceTimer !== null) {
      this.clock.clearTimeout(this.ptyExitDebounceTimer)
      this.ptyExitDebounceTimer = null
    }
    try {
      if (this.initialized) {
        await this.client.loginWatchDestroy(this.watchId)
      }
    } finally {
      if (this.ownsClient) {
        this.client.dispose()
      }
    }
  }

  private async ensureInitialized(): Promise<void> {
    if (this.initialized) {
      return
    }
    await this.client.loginWatchCreate(this.watchId, this.timing)
    this.initialized = true
  }

  private async applyDecisions(decisions: RustLoginSessionWatchDecision[]): Promise<void> {
    for (const decision of decisions) {
      if (this.stopped) {
        return
      }
      switch (decision.action) {
        case 'noop':
          break
        case 'disable':
          this.options.log.log('login-session-watch-disabled', { trigger: decision.trigger })
          await this.stop()
          return
        case 'retire':
          this.options.onRetire({
            cause: 'pam-rejections',
            rejections: decision.rejections,
            resolverHealth: decision.resolverHealth as SystemResolverHealth
          })
          await this.stop()
          return
        case 'schedule_debounce':
          if (this.ptyExitDebounceTimer !== null) {
            this.clock.clearTimeout(this.ptyExitDebounceTimer)
          }
          this.ptyExitDebounceTimer = this.clock.setTimeout(() => {
            this.ptyExitDebounceTimer = null
            void this.runTick('pty-exit')
          }, decision.delayMs)
          break
        case 'schedule_probe': {
          if (this.scheduledProbeTimer !== null) {
            this.clock.clearTimeout(this.scheduledProbeTimer)
          }
          const scheduledAtMs = this.clock.now() + decision.delayMs
          this.scheduledProbeTimer = this.clock.setTimeout(() => {
            this.scheduledProbeTimer = null
            void this.runTick(decision.trigger, scheduledAtMs)
          }, decision.delayMs)
          break
        }
        case 'run_probe':
          await this.executeProbe(decision.trigger)
          break
      }
    }
  }

  private async runTick(trigger: string, scheduledAtMs?: number): Promise<void> {
    if (this.stopped || !this.initialized) {
      return
    }
    const decisions = await this.client.loginWatchStep(this.watchId, {
      kind: 'probe_tick',
      trigger,
      ...(scheduledAtMs !== undefined ? { scheduledAtMs } : {}),
      nowMs: this.clock.now()
    })
    await this.applyDecisions(decisions)
  }

  private async executeProbe(trigger: string): Promise<void> {
    if (this.stopped) {
      return
    }
    const startedAtMs = this.clock.now()
    const abortController = new AbortController()
    this.probeAbortController = abortController
    try {
      const outcome = await this.options.probeLoginSession(abortController.signal)
      if (this.stopped) {
        return
      }
      const resolverHealth =
        outcome && outcome.conclusive && !outcome.ok
          ? await this.options.readResolverHealth(abortController.signal)
          : 'unknown'
      if (this.stopped) {
        return
      }
      const decisions = await this.client.loginWatchStep(this.watchId, {
        kind: 'probe_result',
        trigger,
        startedAtMs,
        nowMs: this.clock.now(),
        outcomePresent: outcome !== null,
        conclusive: outcome?.conclusive ?? false,
        ok: outcome?.ok ?? false,
        resolverHealth
      })
      await this.applyDecisions(decisions)
    } catch (error) {
      this.options.log.log('login-session-probe-error', {
        message: error instanceof Error ? error.message : String(error)
      })
    } finally {
      if (this.probeAbortController === abortController) {
        this.probeAbortController = null
      }
    }
  }
}
