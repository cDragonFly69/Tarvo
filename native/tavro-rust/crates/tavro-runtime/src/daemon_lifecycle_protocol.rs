use crate::daemon_health::{
    DEFAULT_DAEMON_PROTOCOL_VERSION, DEFAULT_HEALTH_CHECK_TIMEOUT_MS, DaemonHealthCheck,
    ProcessLivenessVerdict, check_daemon_health, inspect_daemon_record_process,
};
use crate::daemon_session_snapshot::{
    CheckpointReadOutcome, CheckpointWriteOutcome, TerminalCheckpointFile, read_checkpoint,
    write_checkpoint_atomic,
};
use crate::endpoint_ownership::{
    DEFAULT_ENDPOINT_PROBE_TIMEOUT_MS, DaemonEndpointOwnershipState, DaemonEndpointPublishOutcome,
    DaemonSocketIdentity, ParsedDaemonPid, SocketProbeOutcome, get_daemon_socket_bind_path,
    parse_daemon_pid_file, probe_socket_connect, publish_daemon_endpoint,
    read_daemon_endpoint_ownership_state, read_daemon_socket_identity,
    salvage_pid_from_corrupt_daemon_record,
};
use crate::process_scopes::{
    LoginSessionWatchDecision, LoginSessionWatchEvent, LoginSessionWatchTiming,
    MacosLoginSessionWatchState, ProcessCeilingParse, cgroup_is_inside_user_manager,
    check_scope_unit_ownership, daemon_scope_unit_name, parse_pty_process_ceiling,
    terminal_slice_name,
};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::{self, BufRead, Read, Write};
use std::path::Path;

const MAX_LIFECYCLE_REQUEST_BYTES: usize = 8 * 1024 * 1024;
const MAX_MANAGED_WATCHES: usize = 256;

#[derive(Debug, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum DaemonLifecycleRequest {
    #[serde(rename_all = "camelCase")]
    EndpointBindPath { socket_path: String },
    #[serde(rename_all = "camelCase")]
    EndpointPublish {
        bound_path: String,
        canonical_path: String,
        timeout_ms: Option<u64>,
    },
    #[serde(rename_all = "camelCase")]
    EndpointOwnershipState {
        socket_path: String,
        owned: Option<DaemonSocketIdentity>,
    },
    #[serde(rename_all = "camelCase")]
    EndpointReadIdentity { socket_path: String },
    #[serde(rename_all = "camelCase")]
    EndpointProbe {
        socket_path: String,
        timeout_ms: Option<u64>,
    },
    #[serde(rename_all = "camelCase")]
    ParsePidFile { contents: String },
    #[serde(rename_all = "camelCase")]
    SalvagePid { contents: String },
    #[serde(rename_all = "camelCase")]
    CheckHealth {
        socket_path: String,
        token_path: String,
        protocol_version: Option<u32>,
        timeout_ms: Option<u64>,
    },
    #[serde(rename_all = "camelCase")]
    InspectPidRecord {
        record: ParsedDaemonPid,
        platform: Option<String>,
    },
    #[serde(rename_all = "camelCase")]
    CgroupScopeUnitName { launch_nonce: String },
    #[serde(rename_all = "camelCase")]
    TerminalSliceName { launch_id: String },
    #[serde(rename_all = "camelCase")]
    CgroupCheckUserManager { cgroup_contents: String, uid: u32 },
    #[serde(rename_all = "camelCase")]
    CgroupCheckScopeOwnership {
        cgroup_contents: String,
        unit: String,
    },
    #[serde(rename_all = "camelCase")]
    ParseProcessCeiling { raw: Option<String> },
    #[serde(rename_all = "camelCase")]
    LoginWatchCreate {
        watch_id: String,
        timing: Option<LoginSessionWatchTiming>,
    },
    #[serde(rename_all = "camelCase")]
    LoginWatchStep {
        watch_id: String,
        event: LoginSessionWatchEvent,
    },
    #[serde(rename_all = "camelCase")]
    LoginWatchDestroy { watch_id: String },
    #[serde(rename_all = "camelCase")]
    CheckpointWrite {
        checkpoint_path: String,
        log_path: Option<String>,
        checkpoint: TerminalCheckpointFile,
        max_bytes: Option<usize>,
    },
    #[serde(rename_all = "camelCase")]
    CheckpointRead {
        checkpoint_path: String,
        max_bytes: Option<usize>,
    },
}

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DaemonLifecycleResponse {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bind_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub publish_outcome: Option<DaemonEndpointPublishOutcome>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ownership_state: Option<DaemonEndpointOwnershipState>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub socket_identity: Option<Option<DaemonSocketIdentity>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub probe_outcome: Option<SocketProbeOutcome>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub parsed_pid: Option<Option<ParsedDaemonPid>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub salvaged_pid: Option<Option<u32>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub health: Option<DaemonHealthCheck>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub liveness: Option<ProcessLivenessVerdict>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unit_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub matched: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ceiling: Option<ProcessCeilingParse>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub decisions: Option<Vec<LoginSessionWatchDecision>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub checkpoint_write: Option<CheckpointWriteOutcome>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub checkpoint_read: Option<CheckpointReadOutcome>,
}

impl DaemonLifecycleResponse {
    fn ok_empty() -> Self {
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
pub struct DaemonLifecycleService {
    watches: HashMap<String, MacosLoginSessionWatchState>,
}

impl DaemonLifecycleService {
    pub fn new() -> Self {
        Self {
            watches: HashMap::new(),
        }
    }

    pub fn handle_request(&mut self, req: DaemonLifecycleRequest) -> DaemonLifecycleResponse {
        match req {
            DaemonLifecycleRequest::EndpointBindPath { socket_path } => {
                let bind = get_daemon_socket_bind_path(Path::new(&socket_path));
                DaemonLifecycleResponse {
                    ok: true,
                    bind_path: Some(bind.to_string_lossy().into_owned()),
                    ..DaemonLifecycleResponse::default()
                }
            }
            DaemonLifecycleRequest::EndpointPublish {
                bound_path,
                canonical_path,
                timeout_ms,
            } => match publish_daemon_endpoint(
                Path::new(&bound_path),
                Path::new(&canonical_path),
                timeout_ms.unwrap_or(DEFAULT_ENDPOINT_PROBE_TIMEOUT_MS),
            ) {
                Ok(outcome) => DaemonLifecycleResponse {
                    ok: true,
                    publish_outcome: Some(outcome),
                    ..DaemonLifecycleResponse::default()
                },
                Err(err) => DaemonLifecycleResponse::err(err.to_string()),
            },
            DaemonLifecycleRequest::EndpointOwnershipState { socket_path, owned } => {
                let state = read_daemon_endpoint_ownership_state(Path::new(&socket_path), owned);
                DaemonLifecycleResponse {
                    ok: true,
                    ownership_state: Some(state),
                    ..DaemonLifecycleResponse::default()
                }
            }
            DaemonLifecycleRequest::EndpointReadIdentity { socket_path } => {
                let identity = read_daemon_socket_identity(Path::new(&socket_path));
                DaemonLifecycleResponse {
                    ok: true,
                    socket_identity: Some(identity),
                    ..DaemonLifecycleResponse::default()
                }
            }
            DaemonLifecycleRequest::EndpointProbe {
                socket_path,
                timeout_ms,
            } => {
                let outcome = probe_socket_connect(
                    Path::new(&socket_path),
                    timeout_ms.unwrap_or(DEFAULT_ENDPOINT_PROBE_TIMEOUT_MS),
                );
                DaemonLifecycleResponse {
                    ok: true,
                    probe_outcome: Some(outcome),
                    ..DaemonLifecycleResponse::default()
                }
            }
            DaemonLifecycleRequest::ParsePidFile { contents } => DaemonLifecycleResponse {
                ok: true,
                parsed_pid: Some(parse_daemon_pid_file(&contents)),
                ..DaemonLifecycleResponse::default()
            },
            DaemonLifecycleRequest::SalvagePid { contents } => DaemonLifecycleResponse {
                ok: true,
                salvaged_pid: Some(salvage_pid_from_corrupt_daemon_record(&contents)),
                ..DaemonLifecycleResponse::default()
            },
            DaemonLifecycleRequest::CheckHealth {
                socket_path,
                token_path,
                protocol_version,
                timeout_ms,
            } => {
                let health = check_daemon_health(
                    Path::new(&socket_path),
                    Path::new(&token_path),
                    protocol_version.unwrap_or(DEFAULT_DAEMON_PROTOCOL_VERSION),
                    timeout_ms.unwrap_or(DEFAULT_HEALTH_CHECK_TIMEOUT_MS),
                );
                DaemonLifecycleResponse {
                    ok: true,
                    health: Some(health),
                    ..DaemonLifecycleResponse::default()
                }
            }
            DaemonLifecycleRequest::InspectPidRecord { record, platform } => {
                let target_platform = platform.as_deref().unwrap_or(std::env::consts::OS);
                let liveness = inspect_daemon_record_process(&record, target_platform);
                DaemonLifecycleResponse {
                    ok: true,
                    liveness: Some(liveness),
                    ..DaemonLifecycleResponse::default()
                }
            }
            DaemonLifecycleRequest::CgroupScopeUnitName { launch_nonce } => {
                DaemonLifecycleResponse {
                    ok: true,
                    unit_name: Some(daemon_scope_unit_name(&launch_nonce)),
                    ..DaemonLifecycleResponse::default()
                }
            }
            DaemonLifecycleRequest::TerminalSliceName { launch_id } => DaemonLifecycleResponse {
                ok: true,
                unit_name: Some(terminal_slice_name(&launch_id)),
                ..DaemonLifecycleResponse::default()
            },
            DaemonLifecycleRequest::CgroupCheckUserManager {
                cgroup_contents,
                uid,
            } => DaemonLifecycleResponse {
                ok: true,
                matched: Some(cgroup_is_inside_user_manager(&cgroup_contents, uid)),
                ..DaemonLifecycleResponse::default()
            },
            DaemonLifecycleRequest::CgroupCheckScopeOwnership {
                cgroup_contents,
                unit,
            } => DaemonLifecycleResponse {
                ok: true,
                matched: Some(check_scope_unit_ownership(&cgroup_contents, &unit)),
                ..DaemonLifecycleResponse::default()
            },
            DaemonLifecycleRequest::ParseProcessCeiling { raw } => DaemonLifecycleResponse {
                ok: true,
                ceiling: Some(parse_pty_process_ceiling(raw.as_deref())),
                ..DaemonLifecycleResponse::default()
            },
            DaemonLifecycleRequest::LoginWatchCreate { watch_id, timing } => {
                if watch_id.trim().is_empty() {
                    return DaemonLifecycleResponse::err("watchId must not be empty");
                }
                if !self.watches.contains_key(&watch_id)
                    && self.watches.len() >= MAX_MANAGED_WATCHES
                {
                    return DaemonLifecycleResponse::err(format!(
                        "managed login watch capacity ({MAX_MANAGED_WATCHES}) reached"
                    ));
                }
                let state = MacosLoginSessionWatchState::new(timing.unwrap_or_default());
                self.watches.insert(watch_id, state);
                DaemonLifecycleResponse::ok_empty()
            }
            DaemonLifecycleRequest::LoginWatchStep { watch_id, event } => {
                let Some(watch) = self.watches.get_mut(&watch_id) else {
                    return DaemonLifecycleResponse::err(format!("unknown watchId: {watch_id}"));
                };
                let decisions = watch.step(event);
                DaemonLifecycleResponse {
                    ok: true,
                    decisions: Some(decisions),
                    ..DaemonLifecycleResponse::default()
                }
            }
            DaemonLifecycleRequest::LoginWatchDestroy { watch_id } => {
                if self.watches.remove(&watch_id).is_none() {
                    return DaemonLifecycleResponse::err(format!("unknown watchId: {watch_id}"));
                }
                DaemonLifecycleResponse::ok_empty()
            }
            DaemonLifecycleRequest::CheckpointWrite {
                checkpoint_path,
                log_path,
                checkpoint,
                max_bytes,
            } => match write_checkpoint_atomic(
                Path::new(&checkpoint_path),
                log_path.as_deref().map(Path::new),
                &checkpoint,
                max_bytes,
            ) {
                Ok(outcome) => DaemonLifecycleResponse {
                    ok: true,
                    checkpoint_write: Some(outcome),
                    ..DaemonLifecycleResponse::default()
                },
                Err(err) => DaemonLifecycleResponse::err(err),
            },
            DaemonLifecycleRequest::CheckpointRead {
                checkpoint_path,
                max_bytes,
            } => {
                let outcome = read_checkpoint(Path::new(&checkpoint_path), max_bytes);
                DaemonLifecycleResponse {
                    ok: true,
                    checkpoint_read: Some(outcome),
                    ..DaemonLifecycleResponse::default()
                }
            }
        }
    }
}

pub fn serve_runtime_daemon_lifecycle<R: Read, W: Write>(
    reader: R,
    mut writer: W,
) -> io::Result<()> {
    let mut service = DaemonLifecycleService::new();
    let mut buf_reader = io::BufReader::new(reader);
    loop {
        let mut line = String::new();
        let read_bytes = read_bounded_line(&mut buf_reader, &mut line, MAX_LIFECYCLE_REQUEST_BYTES)?;
        if read_bytes == 0 {
            break;
        }
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let response = match serde_json::from_str::<DaemonLifecycleRequest>(trimmed) {
            Ok(req) => service.handle_request(req),
            Err(err) => DaemonLifecycleResponse::err(format!("invalid request: {err}")),
        };
        serde_json::to_writer(&mut writer, &response)?;
        writer.write_all(b"\n")?;
        writer.flush()?;
    }
    Ok(())
}

fn read_bounded_line<R: BufRead>(
    reader: &mut R,
    out: &mut String,
    max_bytes: usize,
) -> io::Result<usize> {
    let mut total = 0usize;
    loop {
        let buf = reader.fill_buf()?;
        if buf.is_empty() {
            return Ok(total);
        }
        let newline_pos = buf.iter().position(|&b| b == b'\n');
        let take = newline_pos.map(|p| p + 1).unwrap_or(buf.len());
        if total + take > max_bytes {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "runtime-daemon-lifecycle request exceeds 8 MiB",
            ));
        }
        let chunk = std::str::from_utf8(&buf[..take])
            .map_err(|_| io::Error::new(io::ErrorKind::InvalidData, "invalid utf8 in request"))?;
        out.push_str(chunk);
        total += take;
        reader.consume(take);
        if newline_pos.is_some() {
            return Ok(total);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn ndjson_protocol_handles_endpoint_scope_and_unknown_watch_errors() {
        let input = concat!(
            r#"{"op":"endpoint_bind_path","socketPath":"/tmp/d/daemon.sock"}"#,
            "\n",
            r#"{"op":"cgroup_scope_unit_name","launchNonce":"nonce-1"}"#,
            "\n",
            r#"{"op":"login_watch_destroy","watchId":"missing"}"#,
            "\n",
        );
        let mut output = Vec::new();
        serve_runtime_daemon_lifecycle(Cursor::new(input.as_bytes()), &mut output).unwrap();
        let out_str = String::from_utf8(output).unwrap();
        let lines: Vec<serde_json::Value> = out_str
            .lines()
            .map(|l| serde_json::from_str(l).unwrap())
            .collect();
        assert_eq!(lines.len(), 3);
        assert_eq!(lines[0]["ok"], true);
        assert!(lines[0]["bindPath"].as_str().unwrap().contains("/.p"));
        assert_eq!(lines[1]["ok"], true);
        assert_eq!(lines[1]["unitName"], "tavro-daemon-nonce-1.scope");
        assert_eq!(lines[2]["ok"], false);
        assert!(lines[2]["error"].as_str().unwrap().contains("unknown watchId"));
    }
}
