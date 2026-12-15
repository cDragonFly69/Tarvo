import type { SubprocessHandle } from './session-subprocess-handle'
import type { TerminalCheckpointFile } from '../protocol/daemon-checkpoint-file'
import {
  RustPtyFlowController,
  type RustPtyFlowControllerOptions
} from '../../pty/scrollback/rust-pty-flow-controller'
import type {
  ScrollbackSlice,
  ScrollbackStats
} from '../../pty/scrollback/rust-pty-scrollback-client'
import {
  createRustDaemonLifecycleClient,
  type RustCheckpointReadOutcome,
  type RustCheckpointWriteOutcome,
  type RustDaemonLifecycleClient
} from '../../rust-runtime/rust-daemon-lifecycle-client'

export type DaemonSessionRustRecoveryOptions = {
  sessionId: string
  subprocess: Pick<SubprocessHandle, 'pause' | 'resume'>
  lifecycleClient?: RustDaemonLifecycleClient
  flowController?: RustPtyFlowController
  executable?: string
  maxBytes?: number
  highWaterBytes?: number
  lowWaterBytes?: number
  failsafeMs?: number
  stallWatchdogMs?: number
  now?: () => number
}

export type DaemonSessionReconnectResult = {
  checkpointRead: RustCheckpointReadOutcome
  tail: ScrollbackSlice
  stats: ScrollbackStats
}

/**
 * Bridges `DaemonSession` atomic checkpoint persistence (`runtime-daemon-lifecycle`) and
 * bounded scrollback / reconnect tail reading (`RustPtyFlowController` from 6.2).
 * Fails explicitly when `tavro-rust` is unavailable rather than falling back to JS.
 */
export class DaemonSessionRustRecovery {
  private readonly lifecycleClient: RustDaemonLifecycleClient
  private readonly ownsLifecycleClient: boolean
  readonly flowController: RustPtyFlowController
  private readonly ownsFlowController: boolean
  private disposed = false

  constructor(options: DaemonSessionRustRecoveryOptions) {
    this.ownsLifecycleClient = !options.lifecycleClient
    this.lifecycleClient =
      options.lifecycleClient ??
      createRustDaemonLifecycleClient(
        options.executable ? { executable: options.executable } : undefined
      )
    this.ownsFlowController = !options.flowController
    const flowOpts: RustPtyFlowControllerOptions = {
      sessionId: options.sessionId,
      subprocess: options.subprocess,
      ...(options.executable ? { executable: options.executable } : {}),
      ...(options.maxBytes !== undefined ? { maxBytes: options.maxBytes } : {}),
      ...(options.highWaterBytes !== undefined ? { highWaterBytes: options.highWaterBytes } : {}),
      ...(options.lowWaterBytes !== undefined ? { lowWaterBytes: options.lowWaterBytes } : {}),
      ...(options.failsafeMs !== undefined ? { failsafeMs: options.failsafeMs } : {}),
      ...(options.stallWatchdogMs !== undefined
        ? { stallWatchdogMs: options.stallWatchdogMs }
        : {}),
      ...(options.now ? { now: options.now } : {})
    }
    this.flowController = options.flowController ?? new RustPtyFlowController(flowOpts)
  }

  async init(): Promise<void> {
    this.assertNotDisposed()
    await this.flowController.init()
  }

  async appendOutput(
    data: string,
    opts?: { canPauseStream?: boolean; onStreamStall?: () => void }
  ): Promise<{ stats: ScrollbackStats }> {
    this.assertNotDisposed()
    const result = await this.flowController.appendOutput(data, opts)
    return { stats: result.stats }
  }

  async persistSnapshot(
    checkpointPath: string,
    checkpoint: TerminalCheckpointFile,
    opts?: { logPath?: string; maxBytes?: number }
  ): Promise<RustCheckpointWriteOutcome> {
    this.assertNotDisposed()
    return this.lifecycleClient.checkpointWrite(checkpointPath, checkpoint, opts)
  }

  async reconnectRead(
    checkpointPath: string,
    opts?: { checkpointMaxBytes?: number; tailMaxBytes?: number }
  ): Promise<DaemonSessionReconnectResult> {
    this.assertNotDisposed()
    const checkpointRead = await this.lifecycleClient.checkpointRead(
      checkpointPath,
      opts?.checkpointMaxBytes
    )
    if (
      checkpointRead.status === 'readable' &&
      checkpointRead.checkpoint.scrollbackAnsi.length > 0
    ) {
      await this.flowController.clearScrollback()
      await this.flowController.appendOutput(checkpointRead.checkpoint.scrollbackAnsi)
    }
    const tail = await this.flowController.readTail(opts?.tailMaxBytes)
    const { stats } = await this.flowController.getStats()
    return { checkpointRead, tail, stats }
  }

  async dispose(): Promise<void> {
    if (this.disposed) {
      return
    }
    this.disposed = true
    try {
      if (this.ownsFlowController) {
        await this.flowController.dispose()
      }
    } finally {
      if (this.ownsLifecycleClient) {
        this.lifecycleClient.dispose()
      }
    }
  }

  private assertNotDisposed(): void {
    if (this.disposed) {
      throw new Error('DaemonSessionRustRecovery is disposed')
    }
  }
}
