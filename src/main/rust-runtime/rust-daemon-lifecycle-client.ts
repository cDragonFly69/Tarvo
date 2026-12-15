import type { spawnProcess } from '@tavro/process-host'
import { RustNdjsonWorker } from './rust-ndjson-worker'
import type { TerminalCheckpointFile } from '../daemon/protocol/daemon-checkpoint-file'
import type { ParsedDaemonPid } from '../daemon/endpoint/identity/daemon-pid-file-parse'

export type RustSocketIdentity = {
  dev: number
  ino: number
}

export type RustSocketProbeOutcome = 'connected' | 'missing' | 'refused' | 'unknown'

export type RustEndpointPublishOutcome =
  | { status: 'published'; identity: RustSocketIdentity | null }
  | { status: 'occupied' }
  | { status: 'lost' }
  | { status: 'inconclusive' }

export type RustEndpointOwnershipState = 'owned' | 'lost' | 'indeterminate'

export type RustDaemonHealth = 'healthy' | 'unreachable' | 'rejected' | 'pty-spawn-unhealthy'

export type RustDaemonHealthCheck = {
  verdict: RustDaemonHealth
  coverage: 'pty-spawn' | 'handshake'
}

export type RustProcessLivenessVerdict =
  | { status: 'live' }
  | { status: 'exited' }
  | { status: 'unverifiable'; reason: string }

export type RustProcessCeilingParse =
  | { kind: 'off' }
  | { kind: 'limit'; limit: number }
  | { kind: 'invalid' }

export type RustLoginSessionWatchTiming = {
  periodicProbeMs: number
  rejectionRecheckMs: number
  minimumRejectionSpanMs: number
  ptyExitDebounceMs: number
  clientActivityMinGapMs: number
  minProbeGapMs: number
}

export type RustLoginSessionWatchEvent =
  | { kind: 'start'; nowMs: number }
  | { kind: 'pty_exit'; nowMs: number }
  | { kind: 'client_activity'; nowMs: number }
  | { kind: 'probe_tick'; trigger: string; scheduledAtMs?: number; nowMs: number }
  | {
      kind: 'probe_result'
      trigger: string
      startedAtMs: number
      nowMs: number
      outcomePresent: boolean
      conclusive: boolean
      ok: boolean
      resolverHealth: string
    }
  | { kind: 'stop' }

export type RustLoginSessionWatchDecision =
  | { action: 'run_probe'; trigger: string }
  | { action: 'schedule_probe'; delayMs: number; trigger: string }
  | { action: 'schedule_debounce'; delayMs: number }
  | { action: 'retire'; cause: string; rejections: number; resolverHealth: string }
  | { action: 'disable'; trigger: string }
  | { action: 'noop' }

export type RustCheckpointWriteOutcome = {
  bytesWritten: number
  generation: number
}

export type RustCheckpointReadOutcome =
  | { status: 'missing' }
  | { status: 'readable'; checkpoint: TerminalCheckpointFile }
  | { status: 'unreadable'; reason: string }

type DaemonLifecycleRequest =
  | { op: 'endpoint_bind_path'; socketPath: string }
  | { op: 'endpoint_publish'; boundPath: string; canonicalPath: string; timeoutMs?: number }
  | { op: 'endpoint_ownership_state'; socketPath: string; owned: RustSocketIdentity | null }
  | { op: 'endpoint_read_identity'; socketPath: string }
  | { op: 'endpoint_probe'; socketPath: string; timeoutMs?: number }
  | { op: 'parse_pid_file'; contents: string }
  | { op: 'salvage_pid'; contents: string }
  | {
      op: 'check_health'
      socketPath: string
      tokenPath: string
      protocolVersion?: number
      timeoutMs?: number
    }
  | { op: 'inspect_pid_record'; record: ParsedDaemonPid; platform?: string }
  | { op: 'cgroup_scope_unit_name'; launchNonce: string }
  | { op: 'terminal_slice_name'; launchId: string }
  | { op: 'cgroup_check_user_manager'; cgroupContents: string; uid: number }
  | { op: 'cgroup_check_scope_ownership'; cgroupContents: string; unit: string }
  | { op: 'parse_process_ceiling'; raw?: string }
  | { op: 'login_watch_create'; watchId: string; timing?: Partial<RustLoginSessionWatchTiming> }
  | { op: 'login_watch_step'; watchId: string; event: RustLoginSessionWatchEvent }
  | { op: 'login_watch_destroy'; watchId: string }
  | {
      op: 'checkpoint_write'
      checkpointPath: string
      logPath?: string
      checkpoint: TerminalCheckpointFile
      maxBytes?: number
    }
  | { op: 'checkpoint_read'; checkpointPath: string; maxBytes?: number }

type DaemonLifecycleResponse = {
  ok: boolean
  error?: string
  bindPath?: string
  publishOutcome?: RustEndpointPublishOutcome
  ownershipState?: RustEndpointOwnershipState
  socketIdentity?: RustSocketIdentity | null
  probeOutcome?: RustSocketProbeOutcome
  parsedPid?: ParsedDaemonPid | null
  salvagedPid?: number | null
  health?: RustDaemonHealthCheck
  liveness?: RustProcessLivenessVerdict
  unitName?: string
  matched?: boolean
  ceiling?: RustProcessCeilingParse
  decisions?: RustLoginSessionWatchDecision[]
  checkpointWrite?: RustCheckpointWriteOutcome
  checkpointRead?: RustCheckpointReadOutcome
}

export class RustDaemonLifecycleClient {
  private readonly worker: RustNdjsonWorker<DaemonLifecycleRequest, DaemonLifecycleResponse>

  constructor(options?: { executable?: string; spawn?: typeof spawnProcess }) {
    this.worker = new RustNdjsonWorker<DaemonLifecycleRequest, DaemonLifecycleResponse>({
      subcommand: 'runtime-daemon-lifecycle',
      ...(options?.executable ? { executable: options.executable } : {}),
      ...(options?.spawn ? { spawn: options.spawn } : {})
    })
  }

  async endpointBindPath(socketPath: string): Promise<string> {
    const res = await this.call({ op: 'endpoint_bind_path', socketPath })
    return requireField(res.bindPath, 'bindPath', 'endpoint_bind_path')
  }

  async endpointPublish(
    boundPath: string,
    canonicalPath: string,
    timeoutMs?: number
  ): Promise<RustEndpointPublishOutcome> {
    const res = await this.call({ op: 'endpoint_publish', boundPath, canonicalPath, timeoutMs })
    return requireField(res.publishOutcome, 'publishOutcome', 'endpoint_publish')
  }

  async endpointOwnershipState(
    socketPath: string,
    owned: RustSocketIdentity | null
  ): Promise<RustEndpointOwnershipState> {
    const res = await this.call({ op: 'endpoint_ownership_state', socketPath, owned })
    return requireField(res.ownershipState, 'ownershipState', 'endpoint_ownership_state')
  }

  async endpointReadIdentity(socketPath: string): Promise<RustSocketIdentity | null> {
    const res = await this.call({ op: 'endpoint_read_identity', socketPath })
    if (res.socketIdentity === undefined) {
      throw new Error('tavro-rust runtime-daemon-lifecycle (endpoint_read_identity) missing field')
    }
    return res.socketIdentity
  }

  async endpointProbe(socketPath: string, timeoutMs?: number): Promise<RustSocketProbeOutcome> {
    const res = await this.call({ op: 'endpoint_probe', socketPath, timeoutMs })
    return requireField(res.probeOutcome, 'probeOutcome', 'endpoint_probe')
  }

  async parsePidFile(contents: string): Promise<ParsedDaemonPid | null> {
    const res = await this.call({ op: 'parse_pid_file', contents })
    if (res.parsedPid === undefined) {
      throw new Error('tavro-rust runtime-daemon-lifecycle (parse_pid_file) missing field')
    }
    return res.parsedPid
  }

  async salvagePid(contents: string): Promise<number | null> {
    const res = await this.call({ op: 'salvage_pid', contents })
    if (res.salvagedPid === undefined) {
      throw new Error('tavro-rust runtime-daemon-lifecycle (salvage_pid) missing field')
    }
    return res.salvagedPid
  }

  async checkHealth(
    socketPath: string,
    tokenPath: string,
    protocolVersion?: number,
    timeoutMs?: number
  ): Promise<RustDaemonHealthCheck> {
    const res = await this.call({
      op: 'check_health',
      socketPath,
      tokenPath,
      protocolVersion,
      timeoutMs
    })
    return requireField(res.health, 'health', 'check_health')
  }

  async inspectPidRecord(
    record: ParsedDaemonPid,
    platform?: string
  ): Promise<RustProcessLivenessVerdict> {
    const res = await this.call({ op: 'inspect_pid_record', record, platform })
    return requireField(res.liveness, 'liveness', 'inspect_pid_record')
  }

  async cgroupScopeUnitName(launchNonce: string): Promise<string> {
    const res = await this.call({ op: 'cgroup_scope_unit_name', launchNonce })
    return requireField(res.unitName, 'unitName', 'cgroup_scope_unit_name')
  }

  async terminalSliceName(launchId: string): Promise<string> {
    const res = await this.call({ op: 'terminal_slice_name', launchId })
    return requireField(res.unitName, 'unitName', 'terminal_slice_name')
  }

  async cgroupCheckUserManager(cgroupContents: string, uid: number): Promise<boolean> {
    const res = await this.call({ op: 'cgroup_check_user_manager', cgroupContents, uid })
    return requireField(res.matched, 'matched', 'cgroup_check_user_manager')
  }

  async cgroupCheckScopeOwnership(cgroupContents: string, unit: string): Promise<boolean> {
    const res = await this.call({ op: 'cgroup_check_scope_ownership', cgroupContents, unit })
    return requireField(res.matched, 'matched', 'cgroup_check_scope_ownership')
  }

  async parseProcessCeiling(raw?: string): Promise<RustProcessCeilingParse> {
    const res = await this.call({ op: 'parse_process_ceiling', raw })
    return requireField(res.ceiling, 'ceiling', 'parse_process_ceiling')
  }

  async loginWatchCreate(
    watchId: string,
    timing?: Partial<RustLoginSessionWatchTiming>
  ): Promise<void> {
    await this.call({ op: 'login_watch_create', watchId, timing })
  }

  async loginWatchStep(
    watchId: string,
    event: RustLoginSessionWatchEvent
  ): Promise<RustLoginSessionWatchDecision[]> {
    const res = await this.call({ op: 'login_watch_step', watchId, event })
    return requireField(res.decisions, 'decisions', 'login_watch_step')
  }

  async loginWatchDestroy(watchId: string): Promise<void> {
    await this.call({ op: 'login_watch_destroy', watchId })
  }

  async checkpointWrite(
    checkpointPath: string,
    checkpoint: TerminalCheckpointFile,
    opts?: { logPath?: string; maxBytes?: number }
  ): Promise<RustCheckpointWriteOutcome> {
    const res = await this.call({
      op: 'checkpoint_write',
      checkpointPath,
      checkpoint,
      ...(opts?.logPath ? { logPath: opts.logPath } : {}),
      ...(opts?.maxBytes !== undefined ? { maxBytes: opts.maxBytes } : {})
    })
    return requireField(res.checkpointWrite, 'checkpointWrite', 'checkpoint_write')
  }

  async checkpointRead(
    checkpointPath: string,
    maxBytes?: number
  ): Promise<RustCheckpointReadOutcome> {
    const res = await this.call({ op: 'checkpoint_read', checkpointPath, maxBytes })
    return requireField(res.checkpointRead, 'checkpointRead', 'checkpoint_read')
  }

  dispose(): void {
    this.worker.dispose()
  }

  private async call(payload: DaemonLifecycleRequest): Promise<DaemonLifecycleResponse> {
    const res = await this.worker.request(payload)
    if (!res.ok) {
      throw new Error(
        res.error ?? `tavro-rust runtime-daemon-lifecycle (${payload.op}) failed without message`
      )
    }
    return res
  }
}

function requireField<T>(value: T | undefined, field: string, op: string): T {
  if (value === undefined) {
    throw new Error(`tavro-rust runtime-daemon-lifecycle (${op}) returned missing field: ${field}`)
  }
  return value
}

export function createRustDaemonLifecycleClient(options?: {
  executable?: string
  spawn?: typeof spawnProcess
}): RustDaemonLifecycleClient {
  return new RustDaemonLifecycleClient(options)
}
