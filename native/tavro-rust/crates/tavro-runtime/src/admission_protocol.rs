use crate::crash_attribution::{
    AutomaticWorkRunMarkerFile, BootIdentity, SelfInitiatedTreeKill,
    SelfInitiatedTreeKillDetails, SelfInitiatedTreeKillLog, SelfInitiatedTreeKillScope,
    TreeKillRecordMeta, automatic_work_marker_path_for, decide_startup_automatic_work_mode,
    parse_automatic_work_run_marker, read_boot_identity, write_automatic_work_marker_atomic,
};
use crate::host_terminal_ledger::{
    HostTerminalLedger, HostTerminalLedgerEntry, HostTerminalShare, OtherDaemonsShare,
    default_host_terminal_ledger_dir, default_process_alive, parse_host_terminal_ledger_entry,
    resolve_max_host_terminals,
};
use crate::process_growth_breaker::{
    ProcessGrowthLimits, ProcessGrowthSample, ProcessGrowthState, ProcessGrowthVerdict,
    ProcessRow, SessionRootSpec, count_descendants_by_root, evaluate_process_growth,
    sample_os_process_growth,
};
use crate::spawn_admission::{
    AutomaticWorkMode, GateAttemptOutcome, HostPressureLevel, HostTerminalUsage,
    OtherAutomaticWork, SpawnAdmissionLimits, SpawnRequestFacts, TerminalSpawnAdmissionMode,
    TerminalSpawnGateSnapshot, TerminalSpawnGateState,
};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::io::{self, BufRead, Read, Write};
use std::path::{Path, PathBuf};

const MAX_ADMISSION_REQUEST_BYTES: usize = 8 * 1024 * 1024;
const MAX_MANAGED_GATES: usize = 64;
const MAX_MANAGED_GROWTH_STATES: usize = 64;
const MAX_MANAGED_LEDGERS: usize = 64;
const MAX_MANAGED_KILL_LOGS: usize = 64;

#[derive(Debug, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum AdmissionRequest {
    #[serde(rename_all = "camelCase")]
    GateCreate {
        gate_id: String,
        mode: TerminalSpawnAdmissionMode,
        limits: Option<SpawnAdmissionLimits>,
        max_terminals: Option<usize>,
        now_ms: f64,
    },
    #[serde(rename_all = "camelCase")]
    GateAttempt {
        gate_id: String,
        facts: SpawnRequestFacts,
        pressure: HostPressureLevel,
        mode: AutomaticWorkMode,
        others_terminals: Option<usize>,
        others_automatic: Option<OtherAutomaticWork>,
        already_waited: Option<bool>,
        max_override: Option<usize>,
        waiting_count: Option<usize>,
        now_ms: f64,
    },
    #[serde(rename_all = "camelCase")]
    GateCommit {
        gate_id: String,
        lease_id: String,
        session_id: String,
        is_alive: bool,
    },
    #[serde(rename_all = "camelCase")]
    GateAbandon {
        gate_id: String,
        lease_id: String,
    },
    #[serde(rename_all = "camelCase")]
    GateOnSessionExit {
        gate_id: String,
        session_id: String,
    },
    #[serde(rename_all = "camelCase")]
    GateSnapshot {
        gate_id: String,
        waiting: Option<usize>,
    },
    #[serde(rename_all = "camelCase")]
    GateHostUsage {
        gate_id: String,
        max_override: Option<usize>,
    },
    #[serde(rename_all = "camelCase")]
    GateHasRecentAutomaticWork {
        gate_id: String,
        now_ms: f64,
    },
    #[serde(rename_all = "camelCase")]
    GateDestroy { gate_id: String },

    #[serde(rename_all = "camelCase")]
    LedgerCreate {
        ledger_id: String,
        dir: Option<String>,
        max_terminals: Option<usize>,
        pid: Option<u32>,
    },
    #[serde(rename_all = "camelCase")]
    LedgerTryReserve {
        ledger_id: String,
        own: HostTerminalShare,
        maximum: Option<usize>,
        now_ms: f64,
    },
    #[serde(rename_all = "camelCase")]
    LedgerPublish {
        ledger_id: String,
        own: HostTerminalShare,
        now_ms: f64,
    },
    #[serde(rename_all = "camelCase")]
    LedgerReadOthers {
        ledger_id: String,
        now_ms: f64,
    },
    #[serde(rename_all = "camelCase")]
    LedgerClose { ledger_id: String },
    #[serde(rename_all = "camelCase")]
    LedgerDestroy { ledger_id: String },
    #[serde(rename_all = "camelCase")]
    LedgerResolveMax { raw: Option<String> },
    #[serde(rename_all = "camelCase")]
    LedgerDefaultDir {
        platform: String,
        uid: Option<u32>,
    },
    #[serde(rename_all = "camelCase")]
    LedgerParseEntry { raw: String },

    #[serde(rename_all = "camelCase")]
    GrowthCreate { monitor_id: String },
    #[serde(rename_all = "camelCase")]
    GrowthEvaluate {
        monitor_id: String,
        sample: ProcessGrowthSample,
        limits: Option<ProcessGrowthLimits>,
    },
    #[serde(rename_all = "camelCase")]
    GrowthSampleOs {
        monitor_id: String,
        root_pid: u32,
        sessions: Vec<SessionRootSpec>,
        skip_roots: Option<Vec<u32>>,
        limits: Option<ProcessGrowthLimits>,
        now_ms: f64,
    },
    #[serde(rename_all = "camelCase")]
    GrowthCountDescendants {
        rows: Vec<ProcessRow>,
        roots: Vec<u32>,
        skip: Option<Vec<u32>>,
    },
    #[serde(rename_all = "camelCase")]
    GrowthDestroy { monitor_id: String },

    #[serde(rename_all = "camelCase")]
    TreeKillCreate { log_id: String },
    #[serde(rename_all = "camelCase")]
    TreeKillRecord {
        log_id: String,
        pid: u32,
        site: String,
        scope: SelfInitiatedTreeKillScope,
        at: f64,
    },
    #[serde(rename_all = "camelCase")]
    TreeKillFind { log_id: String, at: f64 },
    #[serde(rename_all = "camelCase")]
    TreeKillDetails { log_id: String, gone_at: f64 },
    #[serde(rename_all = "camelCase")]
    TreeKillDestroy { log_id: String },

    #[serde(rename_all = "camelCase")]
    MarkerPathFor { pid_record_path: String },
    #[serde(rename_all = "camelCase")]
    MarkerReadBootIdentity { now_ms: f64 },
    #[serde(rename_all = "camelCase")]
    MarkerDecideStartup {
        previous: Option<AutomaticWorkRunMarkerFile>,
        current: BootIdentity,
        now_ms: f64,
    },
    #[serde(rename_all = "camelCase")]
    MarkerParse { raw: String },
    #[serde(rename_all = "camelCase")]
    MarkerWriteAtomic {
        path: String,
        marker: AutomaticWorkRunMarkerFile,
    },
}

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdmissionResponse {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gate_attempt: Option<GateAttemptOutcome>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub changed: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub snapshot: Option<TerminalSpawnGateSnapshot>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub host_usage: Option<HostTerminalUsage>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub recent_automatic_work: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reserved: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub others_share: Option<OtherDaemonsShare>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_terminals: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub default_dir: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub parsed_ledger_entry: Option<HostTerminalLedgerEntry>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub growth_verdict: Option<ProcessGrowthVerdict>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub descendant_counts: Option<HashMap<u32, usize>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tree_kill_meta: Option<TreeKillRecordMeta>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tree_kills: Option<Vec<SelfInitiatedTreeKill>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tree_kill_details: Option<SelfInitiatedTreeKillDetails>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub marker_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub boot_identity: Option<BootIdentity>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub automatic_work_mode: Option<AutomaticWorkMode>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub parsed_marker: Option<AutomaticWorkRunMarkerFile>,
}

impl AdmissionResponse {
    fn ok() -> Self {
        Self {
            ok: true,
            ..Self::default()
        }
    }

    fn err(msg: impl Into<String>) -> Self {
        Self {
            ok: false,
            error: Some(msg.into()),
            ..Self::default()
        }
    }
}

#[derive(Default)]
pub struct AdmissionService {
    gates: HashMap<String, TerminalSpawnGateState>,
    ledgers: HashMap<String, HostTerminalLedger>,
    growth_states: HashMap<String, ProcessGrowthState>,
    kill_logs: HashMap<String, SelfInitiatedTreeKillLog>,
}

impl AdmissionService {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn handle(&mut self, req: AdmissionRequest) -> AdmissionResponse {
        match req {
            AdmissionRequest::GateCreate {
                gate_id,
                mode,
                limits,
                max_terminals,
                now_ms,
            } => {
                if !self.gates.contains_key(&gate_id) && self.gates.len() >= MAX_MANAGED_GATES {
                    return AdmissionResponse::err("Too many managed gates");
                }
                self.gates.insert(
                    gate_id,
                    TerminalSpawnGateState::new(
                        mode,
                        limits.unwrap_or_default(),
                        max_terminals.unwrap_or(256),
                        now_ms,
                    ),
                );
                AdmissionResponse::ok()
            }
            AdmissionRequest::GateAttempt {
                gate_id,
                facts,
                pressure,
                mode,
                others_terminals,
                others_automatic,
                already_waited,
                max_override,
                waiting_count,
                now_ms,
            } => {
                let Some(gate) = self.gates.get_mut(&gate_id) else {
                    return AdmissionResponse::err(format!("Unknown gateId: {gate_id}"));
                };
                let outcome = gate.attempt(
                    &facts,
                    pressure,
                    mode,
                    others_terminals.unwrap_or(0),
                    &others_automatic.unwrap_or_default(),
                    already_waited.unwrap_or(false),
                    max_override,
                    waiting_count.unwrap_or(0),
                    now_ms,
                );
                let mut res = AdmissionResponse::ok();
                res.gate_attempt = Some(outcome);
                res
            }
            AdmissionRequest::GateCommit {
                gate_id,
                lease_id,
                session_id,
                is_alive,
            } => {
                let Some(gate) = self.gates.get_mut(&gate_id) else {
                    return AdmissionResponse::err(format!("Unknown gateId: {gate_id}"));
                };
                match gate.commit(&lease_id, &session_id, is_alive) {
                    Ok(()) => AdmissionResponse::ok(),
                    Err(e) => AdmissionResponse::err(e),
                }
            }
            AdmissionRequest::GateAbandon { gate_id, lease_id } => {
                let Some(gate) = self.gates.get_mut(&gate_id) else {
                    return AdmissionResponse::err(format!("Unknown gateId: {gate_id}"));
                };
                match gate.abandon(&lease_id) {
                    Ok(()) => AdmissionResponse::ok(),
                    Err(e) => AdmissionResponse::err(e),
                }
            }
            AdmissionRequest::GateOnSessionExit {
                gate_id,
                session_id,
            } => {
                let Some(gate) = self.gates.get_mut(&gate_id) else {
                    return AdmissionResponse::err(format!("Unknown gateId: {gate_id}"));
                };
                let mut res = AdmissionResponse::ok();
                res.changed = Some(gate.on_session_exit(&session_id));
                res
            }
            AdmissionRequest::GateSnapshot { gate_id, waiting } => {
                let Some(gate) = self.gates.get(&gate_id) else {
                    return AdmissionResponse::err(format!("Unknown gateId: {gate_id}"));
                };
                let mut res = AdmissionResponse::ok();
                res.snapshot = Some(gate.snapshot(waiting.unwrap_or(0)));
                res
            }
            AdmissionRequest::GateHostUsage {
                gate_id,
                max_override,
            } => {
                let Some(gate) = self.gates.get(&gate_id) else {
                    return AdmissionResponse::err(format!("Unknown gateId: {gate_id}"));
                };
                let mut res = AdmissionResponse::ok();
                res.host_usage = Some(gate.host_terminal_usage(max_override));
                res
            }
            AdmissionRequest::GateHasRecentAutomaticWork { gate_id, now_ms } => {
                let Some(gate) = self.gates.get(&gate_id) else {
                    return AdmissionResponse::err(format!("Unknown gateId: {gate_id}"));
                };
                let mut res = AdmissionResponse::ok();
                res.recent_automatic_work = Some(gate.has_recent_automatic_work(now_ms));
                res
            }
            AdmissionRequest::GateDestroy { gate_id } => {
                self.gates.remove(&gate_id);
                AdmissionResponse::ok()
            }

            AdmissionRequest::LedgerCreate {
                ledger_id,
                dir,
                max_terminals,
                pid,
            } => {
                if !self.ledgers.contains_key(&ledger_id)
                    && self.ledgers.len() >= MAX_MANAGED_LEDGERS
                {
                    return AdmissionResponse::err("Too many managed ledgers");
                }
                self.ledgers.insert(
                    ledger_id,
                    HostTerminalLedger::new(
                        dir.map(PathBuf::from),
                        max_terminals.unwrap_or(256),
                        pid.unwrap_or_else(std::process::id),
                    ),
                );
                AdmissionResponse::ok()
            }
            AdmissionRequest::LedgerTryReserve {
                ledger_id,
                own,
                maximum,
                now_ms,
            } => {
                let Some(ledger) = self.ledgers.get_mut(&ledger_id) else {
                    return AdmissionResponse::err(format!("Unknown ledgerId: {ledger_id}"));
                };
                let mut res = AdmissionResponse::ok();
                res.reserved = Some(ledger.try_reserve(&own, maximum, now_ms));
                res
            }
            AdmissionRequest::LedgerPublish {
                ledger_id,
                own,
                now_ms,
            } => {
                let Some(ledger) = self.ledgers.get_mut(&ledger_id) else {
                    return AdmissionResponse::err(format!("Unknown ledgerId: {ledger_id}"));
                };
                ledger.publish(&own, now_ms);
                AdmissionResponse::ok()
            }
            AdmissionRequest::LedgerReadOthers { ledger_id, now_ms } => {
                let Some(ledger) = self.ledgers.get(&ledger_id) else {
                    return AdmissionResponse::err(format!("Unknown ledgerId: {ledger_id}"));
                };
                let mut res = AdmissionResponse::ok();
                res.others_share = Some(ledger.read_others(now_ms, default_process_alive));
                res
            }
            AdmissionRequest::LedgerClose { ledger_id } => {
                let Some(ledger) = self.ledgers.get_mut(&ledger_id) else {
                    return AdmissionResponse::err(format!("Unknown ledgerId: {ledger_id}"));
                };
                ledger.close();
                AdmissionResponse::ok()
            }
            AdmissionRequest::LedgerDestroy { ledger_id } => {
                if let Some(mut ledger) = self.ledgers.remove(&ledger_id) {
                    ledger.close();
                }
                AdmissionResponse::ok()
            }
            AdmissionRequest::LedgerResolveMax { raw } => {
                let mut res = AdmissionResponse::ok();
                res.max_terminals = Some(resolve_max_host_terminals(raw.as_deref()));
                res
            }
            AdmissionRequest::LedgerDefaultDir { platform, uid } => {
                let mut res = AdmissionResponse::ok();
                res.default_dir = default_host_terminal_ledger_dir(&platform, uid);
                res
            }
            AdmissionRequest::LedgerParseEntry { raw } => {
                let mut res = AdmissionResponse::ok();
                res.parsed_ledger_entry = parse_host_terminal_ledger_entry(&raw);
                res
            }

            AdmissionRequest::GrowthCreate { monitor_id } => {
                if !self.growth_states.contains_key(&monitor_id)
                    && self.growth_states.len() >= MAX_MANAGED_GROWTH_STATES
                {
                    return AdmissionResponse::err("Too many managed growth monitors");
                }
                self.growth_states
                    .insert(monitor_id, ProcessGrowthState::default());
                AdmissionResponse::ok()
            }
            AdmissionRequest::GrowthEvaluate {
                monitor_id,
                sample,
                limits,
            } => {
                let Some(state) = self.growth_states.get_mut(&monitor_id) else {
                    return AdmissionResponse::err(format!("Unknown monitorId: {monitor_id}"));
                };
                let mut res = AdmissionResponse::ok();
                res.growth_verdict = Some(evaluate_process_growth(
                    state,
                    sample,
                    &limits.unwrap_or_default(),
                ));
                res
            }
            AdmissionRequest::GrowthSampleOs {
                monitor_id,
                root_pid,
                sessions,
                skip_roots,
                limits,
                now_ms,
            } => {
                let Some(state) = self.growth_states.get_mut(&monitor_id) else {
                    return AdmissionResponse::err(format!("Unknown monitorId: {monitor_id}"));
                };
                let skip_set: HashSet<u32> = skip_roots.unwrap_or_default().into_iter().collect();
                let mut res = AdmissionResponse::ok();
                res.growth_verdict = Some(sample_os_process_growth(
                    state,
                    root_pid,
                    &sessions,
                    &skip_set,
                    &limits.unwrap_or_default(),
                    now_ms,
                ));
                res
            }
            AdmissionRequest::GrowthCountDescendants { rows, roots, skip } => {
                let skip_set: HashSet<u32> = skip.unwrap_or_default().into_iter().collect();
                let mut res = AdmissionResponse::ok();
                res.descendant_counts = Some(count_descendants_by_root(&rows, &roots, &skip_set));
                res
            }
            AdmissionRequest::GrowthDestroy { monitor_id } => {
                self.growth_states.remove(&monitor_id);
                AdmissionResponse::ok()
            }

            AdmissionRequest::TreeKillCreate { log_id } => {
                if !self.kill_logs.contains_key(&log_id)
                    && self.kill_logs.len() >= MAX_MANAGED_KILL_LOGS
                {
                    return AdmissionResponse::err("Too many managed tree-kill logs");
                }
                self.kill_logs.insert(log_id, SelfInitiatedTreeKillLog::new());
                AdmissionResponse::ok()
            }
            AdmissionRequest::TreeKillRecord {
                log_id,
                pid,
                site,
                scope,
                at,
            } => {
                let Some(log) = self.kill_logs.get_mut(&log_id) else {
                    return AdmissionResponse::err(format!("Unknown logId: {log_id}"));
                };
                let mut res = AdmissionResponse::ok();
                res.tree_kill_meta = Some(log.record(pid, site, scope, at));
                res
            }
            AdmissionRequest::TreeKillFind { log_id, at } => {
                let Some(log) = self.kill_logs.get(&log_id) else {
                    return AdmissionResponse::err(format!("Unknown logId: {log_id}"));
                };
                let mut res = AdmissionResponse::ok();
                res.tree_kills = Some(log.find(at));
                res
            }
            AdmissionRequest::TreeKillDetails { log_id, gone_at } => {
                let Some(log) = self.kill_logs.get(&log_id) else {
                    return AdmissionResponse::err(format!("Unknown logId: {log_id}"));
                };
                let mut res = AdmissionResponse::ok();
                res.tree_kill_details = Some(log.details(gone_at));
                res
            }
            AdmissionRequest::TreeKillDestroy { log_id } => {
                self.kill_logs.remove(&log_id);
                AdmissionResponse::ok()
            }

            AdmissionRequest::MarkerPathFor { pid_record_path } => {
                let mut res = AdmissionResponse::ok();
                res.marker_path = Some(automatic_work_marker_path_for(&pid_record_path));
                res
            }
            AdmissionRequest::MarkerReadBootIdentity { now_ms } => {
                let mut res = AdmissionResponse::ok();
                res.boot_identity = Some(read_boot_identity(now_ms));
                res
            }
            AdmissionRequest::MarkerDecideStartup {
                previous,
                current,
                now_ms,
            } => {
                let mut res = AdmissionResponse::ok();
                res.automatic_work_mode = Some(decide_startup_automatic_work_mode(
                    previous.as_ref(),
                    &current,
                    now_ms,
                ));
                res
            }
            AdmissionRequest::MarkerParse { raw } => {
                let mut res = AdmissionResponse::ok();
                res.parsed_marker = parse_automatic_work_run_marker(&raw);
                res
            }
            AdmissionRequest::MarkerWriteAtomic { path, marker } => {
                match write_automatic_work_marker_atomic(Path::new(&path), &marker) {
                    Ok(()) => AdmissionResponse::ok(),
                    Err(e) => AdmissionResponse::err(format!("Failed to write marker: {e}")),
                }
            }
        }
    }
}

pub fn serve_runtime_admission<R: BufRead, W: Write>(
    mut reader: R,
    mut writer: W,
) -> io::Result<()> {
    let mut service = AdmissionService::new();
    let mut line_buf = Vec::with_capacity(1024);

    loop {
        line_buf.clear();
        let mut limited = (&mut reader).take((MAX_ADMISSION_REQUEST_BYTES + 1) as u64);
        let bytes_read = limited.read_until(b'\n', &mut line_buf)?;
        if bytes_read == 0 {
            break;
        }
        if line_buf.len() > MAX_ADMISSION_REQUEST_BYTES {
            let err_resp = AdmissionResponse::err("Request line exceeds 8 MiB limit");
            serde_json::to_writer(&mut writer, &err_resp)?;
            writer.write_all(b"\n")?;
            writer.flush()?;
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "Request line exceeds 8 MiB limit",
            ));
        }

        let trimmed = match std::str::from_utf8(&line_buf) {
            Ok(s) => s.trim(),
            Err(e) => {
                let err_resp = AdmissionResponse::err(format!("Invalid UTF-8 request: {e}"));
                serde_json::to_writer(&mut writer, &err_resp)?;
                writer.write_all(b"\n")?;
                writer.flush()?;
                continue;
            }
        };

        if trimmed.is_empty() {
            continue;
        }

        let response = match serde_json::from_str::<AdmissionRequest>(trimmed) {
            Ok(req) => service.handle(req),
            Err(e) => AdmissionResponse::err(format!("Invalid request JSON: {e}")),
        };
        serde_json::to_writer(&mut writer, &response)?;
        writer.write_all(b"\n")?;
        writer.flush()?;
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn ndjson_service_handles_gate_growth_and_tree_kill_roundtrip() {
        let requests = [
            serde_json::json!({
                "op": "gate_create",
                "gateId": "g1",
                "mode": "enforce",
                "maxTerminals": 16,
                "nowMs": 1000.0
            }),
            serde_json::json!({
                "op": "gate_attempt",
                "gateId": "g1",
                "facts": {
                    "clientId": "c1",
                    "declaredIntent": "interactive",
                    "hasAgentSessionClaim": false,
                    "hasHistorySeed": false,
                    "deadlineAt": 5000.0
                },
                "pressure": "ok",
                "mode": { "kind": "normal" },
                "nowMs": 1000.0
            }),
            serde_json::json!({
                "op": "tree_kill_create",
                "logId": "k1"
            }),
            serde_json::json!({
                "op": "tree_kill_record",
                "logId": "k1",
                "pid": 4321,
                "site": "test-site",
                "scope": "win-taskkill-tree",
                "at": 4900.0
            }),
            serde_json::json!({
                "op": "tree_kill_details",
                "logId": "k1",
                "goneAt": 5000.0
            }),
        ]
        .into_iter()
        .map(|v| v.to_string())
        .collect::<Vec<_>>()
        .join("\n");

        let mut out = Vec::new();
        serve_runtime_admission(Cursor::new(requests.as_bytes()), &mut out).expect("serve");
        let lines: Vec<AdmissionResponse> = String::from_utf8(out)
            .unwrap()
            .lines()
            .map(|l| serde_json::from_str(l).unwrap())
            .collect();
        assert_eq!(lines.len(), 5);
        assert!(lines.iter().all(|r| r.ok));
        assert!(matches!(
            lines[1].gate_attempt,
            Some(GateAttemptOutcome::Lease { .. })
        ));
        let details = lines[4].tree_kill_details.as_ref().expect("details");
        assert_eq!(details.self_initiated_tree_kill_count, Some(1));
    }
}
