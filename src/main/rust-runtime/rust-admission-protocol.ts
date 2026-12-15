import type {
  AutomaticWorkMode,
  HostPressureLevel,
  SpawnAdmissionDecision,
  SpawnAdmissionLimits,
  SpawnCharge,
  SpawnDeferralReason,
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

export type RustGateAttemptOutcome =
  | {
      kind: 'lease'
      leaseId: string
      charge: SpawnCharge
      decision: SpawnAdmissionDecision
      armAutomaticWork: boolean
      firstDecision: boolean
    }
  | {
      kind: 'wait'
      untilMs: number | null
      decision: SpawnAdmissionDecision
      charge: SpawnCharge
      firstDecision: boolean
    }
  | {
      kind: 'defer'
      reason: SpawnDeferralReason
      charge: SpawnCharge
      firstDecision: boolean
    }
  | {
      kind: 'refuse_pressure'
      charge: SpawnCharge
      firstDecision: boolean
    }
  | {
      kind: 'refuse_host_cap'
      charge: SpawnCharge
      inUse: number
      limit: number
      deferReason: SpawnDeferralReason | null
    }

export type RustProcessRow = { pid: number; ppid: number }

export type RustProcessGrowthSample = {
  atMs: number
  hostDescendants: number | null
  scopes: Record<string, number>
}

export type RustSessionRootSpec = {
  sessionId: string
  pid: number | null
}

export type RustTreeKillRecordMeta = {
  recorded: boolean
  coalesceKey: string
  minIntervalMs: number
}

export type RustSelfInitiatedTreeKillDetails = {
  selfInitiatedTreeKillCount?: number
  selfInitiatedGroupKillCount?: number
  selfInitiatedKills?: string
}

export type AdmissionRequest =
  | {
      op: 'gate_create'
      gateId: string
      mode: TerminalSpawnAdmissionMode
      limits?: SpawnAdmissionLimits
      maxTerminals?: number
      nowMs: number
    }
  | {
      op: 'gate_attempt'
      gateId: string
      facts: SpawnRequestFacts
      pressure: HostPressureLevel
      mode: AutomaticWorkMode
      othersTerminals?: number
      othersAutomatic?: OtherAutomaticWork
      alreadyWaited?: boolean
      maxOverride?: number
      waitingCount?: number
      nowMs: number
    }
  | { op: 'gate_commit'; gateId: string; leaseId: string; sessionId: string; isAlive: boolean }
  | { op: 'gate_abandon'; gateId: string; leaseId: string }
  | { op: 'gate_on_session_exit'; gateId: string; sessionId: string }
  | { op: 'gate_snapshot'; gateId: string; waiting?: number }
  | { op: 'gate_host_usage'; gateId: string; maxOverride?: number }
  | { op: 'gate_has_recent_automatic_work'; gateId: string; nowMs: number }
  | { op: 'gate_destroy'; gateId: string }
  | {
      op: 'ledger_create'
      ledgerId: string
      dir: string | null
      maxTerminals?: number
      pid?: number
    }
  | {
      op: 'ledger_try_reserve'
      ledgerId: string
      own: HostTerminalShare
      maximum?: number
      nowMs: number
    }
  | { op: 'ledger_publish'; ledgerId: string; own: HostTerminalShare; nowMs: number }
  | { op: 'ledger_read_others'; ledgerId: string; nowMs: number }
  | { op: 'ledger_close'; ledgerId: string }
  | { op: 'ledger_destroy'; ledgerId: string }
  | { op: 'ledger_resolve_max'; raw: string | null }
  | { op: 'ledger_default_dir'; platform: string; uid: number | null }
  | { op: 'ledger_parse_entry'; raw: string }
  | { op: 'growth_create'; monitorId: string }
  | {
      op: 'growth_evaluate'
      monitorId: string
      sample: RustProcessGrowthSample
      limits?: ProcessGrowthLimits
    }
  | {
      op: 'growth_sample_os'
      monitorId: string
      rootPid: number
      sessions: RustSessionRootSpec[]
      skipRoots?: number[]
      limits?: ProcessGrowthLimits
      nowMs: number
    }
  | { op: 'growth_count_descendants'; rows: RustProcessRow[]; roots: number[]; skip?: number[] }
  | { op: 'growth_destroy'; monitorId: string }
  | { op: 'tree_kill_create'; logId: string }
  | {
      op: 'tree_kill_record'
      logId: string
      pid: number
      site: string
      scope: SelfInitiatedTreeKillScope
      at: number
    }
  | { op: 'tree_kill_find'; logId: string; at: number }
  | { op: 'tree_kill_details'; logId: string; goneAt: number }
  | { op: 'tree_kill_destroy'; logId: string }
  | { op: 'marker_path_for'; pidRecordPath: string }
  | { op: 'marker_read_boot_identity'; nowMs: number }
  | {
      op: 'marker_decide_startup'
      previous: AutomaticWorkRunMarker | null
      current: BootIdentity
      nowMs: number
    }
  | { op: 'marker_parse'; raw: string }
  | { op: 'marker_write_atomic'; path: string; marker: AutomaticWorkRunMarker }

export type AdmissionResponse = {
  ok: boolean
  error?: string
  gateAttempt?: RustGateAttemptOutcome
  changed?: boolean
  snapshot?: TerminalSpawnGateSnapshot
  hostUsage?: HostTerminalUsage
  recentAutomaticWork?: boolean
  reserved?: boolean
  othersShare?: OtherDaemonsShare
  maxTerminals?: number
  defaultDir?: string | null
  parsedLedgerEntry?: HostTerminalLedgerEntry | null
  growthVerdict?: ProcessGrowthVerdict
  descendantCounts?: Record<string, number>
  treeKillMeta?: RustTreeKillRecordMeta
  treeKills?: SelfInitiatedTreeKill[]
  treeKillDetails?: RustSelfInitiatedTreeKillDetails
  markerPath?: string
  bootIdentity?: BootIdentity
  automaticWorkMode?: AutomaticWorkMode
  parsedMarker?: AutomaticWorkRunMarker | null
}
