import type { spawnProcess } from '@tavro/process-host'
import { RustNdjsonWorker } from './rust-ndjson-worker'
import type {
  AutomaticWorkMode,
  HostPressureLevel,
  SpawnAdmissionLimits,
  SpawnRequestFacts
} from '../../shared/terminal/pty/admission/spawn-admission-contract'
import type { HostTerminalUsage } from '../../shared/terminal/runtime-policy/terminal-limit-policy'
import type { OtherAutomaticWork } from '../../shared/terminal/pty/admission/host-automatic-work-budget'
import type {
  AutomaticWorkRunMarker,
  BootIdentity
} from '../../shared/terminal/pty/admission/automatic-work-run-marker'
import type {
  HostTerminalLedgerEntry,
  HostTerminalShare
} from '../daemon/admission/host-terminal-ledger-entry'
import type { OtherDaemonsShare } from '../daemon/admission/host-terminal-ledger'
import type {
  ProcessGrowthLimits,
  ProcessGrowthVerdict
} from '../daemon/admission/process-growth-breaker'
import type { TerminalSpawnAdmissionMode } from '../daemon/admission/terminal-spawn-admission-mode'
import type { TerminalSpawnGateSnapshot } from '../daemon/admission/terminal-spawn-gate'
import type {
  SelfInitiatedTreeKill,
  SelfInitiatedTreeKillScope
} from '../crash-reporting/process-exits/self-initiated-tree-kill-log'
import type {
  AdmissionRequest,
  AdmissionResponse,
  RustGateAttemptOutcome,
  RustProcessGrowthSample,
  RustProcessRow,
  RustSelfInitiatedTreeKillDetails,
  RustSessionRootSpec,
  RustTreeKillRecordMeta
} from './rust-admission-protocol'

export type {
  RustGateAttemptOutcome,
  RustProcessGrowthSample,
  RustProcessRow,
  RustSelfInitiatedTreeKillDetails,
  RustSessionRootSpec,
  RustTreeKillRecordMeta
} from './rust-admission-protocol'

function requireField<T>(value: T | undefined, field: string, op: string): T {
  if (value === undefined) {
    throw new Error(`Rust admission response missing ${field} for ${op}`)
  }
  return value
}

export class RustAdmissionClient {
  private readonly worker: RustNdjsonWorker<AdmissionRequest, AdmissionResponse>

  constructor(options?: { executable?: string; spawn?: typeof spawnProcess }) {
    this.worker = new RustNdjsonWorker<AdmissionRequest, AdmissionResponse>({
      subcommand: 'runtime-admission',
      ...(options?.executable ? { executable: options.executable } : {}),
      ...(options?.spawn ? { spawn: options.spawn } : {})
    })
  }

  async gateCreate(
    gateId: string,
    mode: TerminalSpawnAdmissionMode,
    options?: { limits?: SpawnAdmissionLimits; maxTerminals?: number; nowMs?: number }
  ): Promise<void> {
    await this.call({
      op: 'gate_create',
      gateId,
      mode,
      ...(options?.limits ? { limits: options.limits } : {}),
      ...(options?.maxTerminals !== undefined ? { maxTerminals: options.maxTerminals } : {}),
      nowMs: options?.nowMs ?? Date.now()
    })
  }

  async gateAttempt(
    gateId: string,
    args: {
      facts: SpawnRequestFacts
      pressure: HostPressureLevel
      mode: AutomaticWorkMode
      othersTerminals?: number
      othersAutomatic?: OtherAutomaticWork
      alreadyWaited?: boolean
      maxOverride?: number
      waitingCount?: number
      nowMs?: number
    }
  ): Promise<RustGateAttemptOutcome> {
    const res = await this.call({
      op: 'gate_attempt',
      gateId,
      ...args,
      nowMs: args.nowMs ?? Date.now()
    })
    return requireField(res.gateAttempt, 'gateAttempt', 'gate_attempt')
  }

  async gateCommit(
    gateId: string,
    leaseId: string,
    sessionId: string,
    isAlive: boolean
  ): Promise<void> {
    await this.call({ op: 'gate_commit', gateId, leaseId, sessionId, isAlive })
  }

  async gateAbandon(gateId: string, leaseId: string): Promise<void> {
    await this.call({ op: 'gate_abandon', gateId, leaseId })
  }

  async gateOnSessionExit(gateId: string, sessionId: string): Promise<boolean> {
    const res = await this.call({ op: 'gate_on_session_exit', gateId, sessionId })
    return requireField(res.changed, 'changed', 'gate_on_session_exit')
  }

  async gateSnapshot(gateId: string, waiting?: number): Promise<TerminalSpawnGateSnapshot> {
    const res = await this.call({ op: 'gate_snapshot', gateId, waiting })
    return requireField(res.snapshot, 'snapshot', 'gate_snapshot')
  }

  async gateHostUsage(gateId: string, maxOverride?: number): Promise<HostTerminalUsage> {
    const res = await this.call({ op: 'gate_host_usage', gateId, maxOverride })
    return requireField(res.hostUsage, 'hostUsage', 'gate_host_usage')
  }

  async gateHasRecentAutomaticWork(gateId: string, nowMs = Date.now()): Promise<boolean> {
    const res = await this.call({ op: 'gate_has_recent_automatic_work', gateId, nowMs })
    return requireField(
      res.recentAutomaticWork,
      'recentAutomaticWork',
      'gate_has_recent_automatic_work'
    )
  }

  async gateDestroy(gateId: string): Promise<void> {
    await this.call({ op: 'gate_destroy', gateId })
  }

  async ledgerCreate(
    ledgerId: string,
    options: { dir: string | null; maxTerminals?: number; pid?: number }
  ): Promise<void> {
    await this.call({ op: 'ledger_create', ledgerId, ...options })
  }

  async ledgerTryReserve(
    ledgerId: string,
    own: HostTerminalShare,
    maximum?: number,
    nowMs = Date.now()
  ): Promise<boolean> {
    const res = await this.call({ op: 'ledger_try_reserve', ledgerId, own, maximum, nowMs })
    return requireField(res.reserved, 'reserved', 'ledger_try_reserve')
  }

  async ledgerPublish(ledgerId: string, own: HostTerminalShare, nowMs = Date.now()): Promise<void> {
    await this.call({ op: 'ledger_publish', ledgerId, own, nowMs })
  }

  async ledgerReadOthers(ledgerId: string, nowMs = Date.now()): Promise<OtherDaemonsShare> {
    const res = await this.call({ op: 'ledger_read_others', ledgerId, nowMs })
    return requireField(res.othersShare, 'othersShare', 'ledger_read_others')
  }

  async ledgerClose(ledgerId: string): Promise<void> {
    await this.call({ op: 'ledger_close', ledgerId })
  }

  async ledgerDestroy(ledgerId: string): Promise<void> {
    await this.call({ op: 'ledger_destroy', ledgerId })
  }

  async ledgerResolveMax(raw: string | null): Promise<number> {
    const res = await this.call({ op: 'ledger_resolve_max', raw })
    return requireField(res.maxTerminals, 'maxTerminals', 'ledger_resolve_max')
  }

  async ledgerDefaultDir(platform: string, uid: number | null): Promise<string | null> {
    const res = await this.call({ op: 'ledger_default_dir', platform, uid })
    return res.defaultDir ?? null
  }

  async ledgerParseEntry(raw: string): Promise<HostTerminalLedgerEntry | null> {
    const res = await this.call({ op: 'ledger_parse_entry', raw })
    return res.parsedLedgerEntry ?? null
  }

  async growthCreate(monitorId: string): Promise<void> {
    await this.call({ op: 'growth_create', monitorId })
  }

  async growthEvaluate(
    monitorId: string,
    sample: RustProcessGrowthSample,
    limits?: ProcessGrowthLimits
  ): Promise<ProcessGrowthVerdict> {
    const res = await this.call({ op: 'growth_evaluate', monitorId, sample, limits })
    return requireField(res.growthVerdict, 'growthVerdict', 'growth_evaluate')
  }

  async growthSampleOs(
    monitorId: string,
    args: {
      rootPid: number
      sessions: RustSessionRootSpec[]
      skipRoots?: number[]
      limits?: ProcessGrowthLimits
      nowMs?: number
    }
  ): Promise<ProcessGrowthVerdict> {
    const res = await this.call({
      op: 'growth_sample_os',
      monitorId,
      ...args,
      nowMs: args.nowMs ?? Date.now()
    })
    return requireField(res.growthVerdict, 'growthVerdict', 'growth_sample_os')
  }

  async growthCountDescendants(
    rows: RustProcessRow[],
    roots: number[],
    skip?: number[]
  ): Promise<Record<string, number>> {
    const res = await this.call({ op: 'growth_count_descendants', rows, roots, skip })
    return requireField(res.descendantCounts, 'descendantCounts', 'growth_count_descendants')
  }

  async growthDestroy(monitorId: string): Promise<void> {
    await this.call({ op: 'growth_destroy', monitorId })
  }

  async treeKillCreate(logId: string): Promise<void> {
    await this.call({ op: 'tree_kill_create', logId })
  }

  async treeKillRecord(
    logId: string,
    entry: { pid: number; site: string; scope: SelfInitiatedTreeKillScope; at?: number }
  ): Promise<RustTreeKillRecordMeta> {
    const res = await this.call({
      op: 'tree_kill_record',
      logId,
      ...entry,
      at: entry.at ?? Date.now()
    })
    return requireField(res.treeKillMeta, 'treeKillMeta', 'tree_kill_record')
  }

  async treeKillFind(logId: string, at: number): Promise<SelfInitiatedTreeKill[]> {
    const res = await this.call({ op: 'tree_kill_find', logId, at })
    return requireField(res.treeKills, 'treeKills', 'tree_kill_find')
  }

  async treeKillDetails(logId: string, goneAt: number): Promise<RustSelfInitiatedTreeKillDetails> {
    const res = await this.call({ op: 'tree_kill_details', logId, goneAt })
    return requireField(res.treeKillDetails, 'treeKillDetails', 'tree_kill_details')
  }

  async treeKillDestroy(logId: string): Promise<void> {
    await this.call({ op: 'tree_kill_destroy', logId })
  }

  async markerPathFor(pidRecordPath: string): Promise<string> {
    const res = await this.call({ op: 'marker_path_for', pidRecordPath })
    return requireField(res.markerPath, 'markerPath', 'marker_path_for')
  }

  async markerReadBootIdentity(nowMs = Date.now()): Promise<BootIdentity> {
    const res = await this.call({ op: 'marker_read_boot_identity', nowMs })
    return requireField(res.bootIdentity, 'bootIdentity', 'marker_read_boot_identity')
  }

  async markerDecideStartup(
    previous: AutomaticWorkRunMarker | null,
    current: BootIdentity,
    nowMs = Date.now()
  ): Promise<AutomaticWorkMode> {
    const res = await this.call({ op: 'marker_decide_startup', previous, current, nowMs })
    return requireField(res.automaticWorkMode, 'automaticWorkMode', 'marker_decide_startup')
  }

  async markerParse(raw: string): Promise<AutomaticWorkRunMarker | null> {
    const res = await this.call({ op: 'marker_parse', raw })
    return res.parsedMarker ?? null
  }

  async markerWriteAtomic(path: string, marker: AutomaticWorkRunMarker): Promise<void> {
    await this.call({ op: 'marker_write_atomic', path, marker })
  }

  dispose(): void {
    this.worker.dispose()
  }

  private async call(request: AdmissionRequest): Promise<AdmissionResponse> {
    const response = await this.worker.request(request)
    if (!response.ok) {
      throw new Error(response.error || `Rust admission failed for ${request.op}`)
    }
    return response
  }
}
