//! Bounded NDJSON-over-stdio protocol handler for `tavro-cli remote-ssh-scheduler`.
//!
//! Supports both stateless per-request transitions and persistent bounded multi-request
//! sessions over a single stdio pipe. Zero timers and zero socket I/O.

use crate::{
    protocol::{MAX_REQUEST_BYTES, read_bounded_line, write_json_line},
    ssh_host_sleep_hold::{
        DEFAULT_WAKE_SUPPRESSION_WINDOW_MS, SshHostSleepHoldState, evaluate_host_sleep_hold,
        format_ssh_host_asleep_error, should_retry_after_network_return,
    },
    ssh_mux_scheduler::{
        MultiplexerWriterLane, MuxClearResult, MuxLaneLimits, MuxQueueItem, MuxSchedulerState,
        MuxSelectResult, check_mux_admission,
    },
    ssh_reconnect_errors::{SshErrorInput, classify_ssh_error},
    ssh_reconnect_ladder::{
        CONNECT_TIMEOUT_MS, FLAP_DELAY_CAP_MS, MIN_SSH_RELAY_GRACE_PERIOD_SECONDS,
        RECONNECT_BACKOFF_MS, RELAY_REESTABLISH_BUDGET_MS, STABLE_CONNECTION_MS,
        SshReconnectLadderState,
    },
};
use serde::Deserialize;
use std::{
    collections::HashMap,
    io::{BufRead, Write},
};

pub const MAX_SCHEDULER_SESSIONS: usize = 256;

#[derive(Debug, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
enum SshSchedulerRequest {
    LadderConstants,
    LadderNext {
        state: SshReconnectLadderState,
        #[serde(rename = "nowMs")]
        now_ms: f64,
    },
    LadderMarkConnected {
        state: SshReconnectLadderState,
        #[serde(rename = "nowMs")]
        now_ms: f64,
    },
    LadderMarkAttemptFailed {
        state: SshReconnectLadderState,
    },
    LadderReset,
    ClassifyError {
        input: SshErrorInput,
    },
    SleepHoldEvaluate {
        #[serde(rename = "targetId")]
        target_id: String,
        #[serde(rename = "vmAsleep", default)]
        vm_asleep: Option<bool>,
        #[serde(default)]
        state: Option<SshHostSleepHoldState>,
        #[serde(rename = "nowMs", default)]
        now_ms: Option<f64>,
    },
    SleepHoldSleep {
        #[serde(default)]
        state: SshHostSleepHoldState,
        #[serde(rename = "nowMs")]
        now_ms: f64,
    },
    SleepHoldWake {
        #[serde(default)]
        state: SshHostSleepHoldState,
        #[serde(rename = "nowMs")]
        now_ms: f64,
        #[serde(rename = "suppressionWindowMs", default)]
        suppression_window_ms: Option<u64>,
    },
    SleepHoldFormatError {
        label: String,
    },
    RetryAfterNetworkReturn {
        status: String,
        #[serde(rename = "hasReconnectTimer")]
        has_reconnect_timer: bool,
        #[serde(rename = "backgroundAttemptStartedAtMs", default)]
        background_attempt_started_at_ms: Option<f64>,
        #[serde(rename = "nowMs")]
        now_ms: f64,
        #[serde(rename = "mayRedial")]
        may_redial: bool,
        #[serde(rename = "awaitingCredential")]
        awaiting_credential: bool,
    },
    MuxCheckAdmission {
        lane: MultiplexerWriterLane,
        bytes: usize,
        #[serde(rename = "retainedOrdinaryBytes")]
        retained_ordinary_bytes: usize,
        #[serde(rename = "retainedOrdinaryFrames")]
        retained_ordinary_frames: usize,
        #[serde(rename = "retainedControlBytes")]
        retained_control_bytes: usize,
        #[serde(rename = "retainedControlFrames")]
        retained_control_frames: usize,
        #[serde(default)]
        limits: Option<MuxLaneLimits>,
    },
    MuxEnqueue {
        #[serde(default)]
        state: MuxSchedulerState,
        id: u64,
        lane: MultiplexerWriterLane,
        #[serde(default)]
        bytes: usize,
        #[serde(default)]
        limits: Option<MuxLaneLimits>,
    },
    MuxSelect {
        #[serde(default)]
        state: MuxSchedulerState,
        #[serde(default)]
        limits: Option<MuxLaneLimits>,
    },
    MuxClear {
        #[serde(default)]
        state: MuxSchedulerState,
    },
    MuxSessionCreate {
        #[serde(rename = "sessionId")]
        session_id: String,
        #[serde(default)]
        limits: Option<MuxLaneLimits>,
    },
    MuxSessionEnqueue {
        #[serde(rename = "sessionId")]
        session_id: String,
        id: u64,
        lane: MultiplexerWriterLane,
        #[serde(default)]
        bytes: usize,
    },
    MuxSessionSelect {
        #[serde(rename = "sessionId")]
        session_id: String,
    },
    MuxSessionClear {
        #[serde(rename = "sessionId")]
        session_id: String,
    },
    MuxSessionClose {
        #[serde(rename = "sessionId")]
        session_id: String,
    },
}

struct MuxSession {
    state: MuxSchedulerState,
    limits: MuxLaneLimits,
}

pub fn serve_remote_ssh_scheduler<R: BufRead, W: Write>(
    mut reader: R,
    writer: &mut W,
) -> Result<(), Box<dyn std::error::Error>> {
    let mut sessions: HashMap<String, MuxSession> = HashMap::new();
    while let Some(line) = read_bounded_line(&mut reader, MAX_REQUEST_BYTES)? {
        if line.trim().is_empty() {
            continue;
        }
        let req: SshSchedulerRequest = serde_json::from_str(&line)?;
        match req {
            SshSchedulerRequest::LadderConstants => {
                write_json_line(
                    writer,
                    &serde_json::json!({
                        "backoffMs": RECONNECT_BACKOFF_MS,
                        "connectTimeoutMs": CONNECT_TIMEOUT_MS,
                        "minRelayGraceSeconds": MIN_SSH_RELAY_GRACE_PERIOD_SECONDS,
                        "stableConnectionMs": STABLE_CONNECTION_MS,
                        "relayReestablishBudgetMs": RELAY_REESTABLISH_BUDGET_MS,
                        "flapDelayCapMs": FLAP_DELAY_CAP_MS,
                    }),
                )?;
            }
            SshSchedulerRequest::LadderNext { mut state, now_ms } => {
                let decision = state.next(now_ms);
                write_json_line(
                    writer,
                    &serde_json::json!({ "state": state, "decision": decision }),
                )?;
            }
            SshSchedulerRequest::LadderMarkConnected { mut state, now_ms } => {
                state.mark_connected(now_ms);
                write_json_line(writer, &serde_json::json!({ "state": state }))?;
            }
            SshSchedulerRequest::LadderMarkAttemptFailed { mut state } => {
                state.mark_attempt_failed();
                write_json_line(writer, &serde_json::json!({ "state": state }))?;
            }
            SshSchedulerRequest::LadderReset => {
                let state = SshReconnectLadderState::new();
                write_json_line(writer, &serde_json::json!({ "state": state }))?;
            }
            SshSchedulerRequest::ClassifyError { input } => {
                let classification = classify_ssh_error(&input)?;
                write_json_line(
                    writer,
                    &serde_json::json!({ "classification": classification }),
                )?;
            }
            SshSchedulerRequest::SleepHoldEvaluate {
                target_id,
                vm_asleep,
                state,
                now_ms,
            } => {
                let evaluation = evaluate_host_sleep_hold(&target_id, vm_asleep, state, now_ms);
                write_json_line(writer, &evaluation)?;
            }
            SshSchedulerRequest::SleepHoldSleep { mut state, now_ms } => {
                state.on_host_sleep(now_ms);
                write_json_line(writer, &serde_json::json!({ "state": state }))?;
            }
            SshSchedulerRequest::SleepHoldWake {
                mut state,
                now_ms,
                suppression_window_ms,
            } => {
                state.on_host_wake(
                    now_ms,
                    suppression_window_ms.unwrap_or(DEFAULT_WAKE_SUPPRESSION_WINDOW_MS),
                );
                write_json_line(writer, &serde_json::json!({ "state": state }))?;
            }
            SshSchedulerRequest::SleepHoldFormatError { label } => {
                let payload = format_ssh_host_asleep_error(&label);
                write_json_line(writer, &payload)?;
            }
            SshSchedulerRequest::RetryAfterNetworkReturn {
                status,
                has_reconnect_timer,
                background_attempt_started_at_ms,
                now_ms,
                may_redial,
                awaiting_credential,
            } => {
                let should_retry = should_retry_after_network_return(
                    &status,
                    has_reconnect_timer,
                    background_attempt_started_at_ms,
                    now_ms,
                    may_redial,
                    awaiting_credential,
                );
                write_json_line(writer, &serde_json::json!({ "shouldRetry": should_retry }))?;
            }
            SshSchedulerRequest::MuxCheckAdmission {
                lane,
                bytes,
                retained_ordinary_bytes,
                retained_ordinary_frames,
                retained_control_bytes,
                retained_control_frames,
                limits,
            } => {
                let result = check_mux_admission(
                    lane,
                    bytes,
                    retained_ordinary_bytes,
                    retained_ordinary_frames,
                    retained_control_bytes,
                    retained_control_frames,
                    limits.unwrap_or_default(),
                );
                write_json_line(writer, &result)?;
            }
            SshSchedulerRequest::MuxEnqueue {
                mut state,
                id,
                lane,
                bytes,
                limits,
            } => {
                state.validate_bounds()?;
                let admission = state.enqueue(
                    MuxQueueItem { id, bytes },
                    lane,
                    limits.unwrap_or_default(),
                );
                write_json_line(
                    writer,
                    &serde_json::json!({
                        "admitted": admission.admitted,
                        "reason": admission.reason,
                        "state": state,
                    }),
                )?;
            }
            SshSchedulerRequest::MuxSelect { mut state, limits } => {
                state.validate_bounds()?;
                let selected = state.select(limits.unwrap_or_default());
                let result = MuxSelectResult {
                    selected_id: selected.map(|(id, _)| id),
                    lane: selected.map(|(_, lane)| lane),
                    state,
                };
                write_json_line(writer, &result)?;
            }
            SshSchedulerRequest::MuxClear { mut state } => {
                state.validate_bounds()?;
                let cleared_ids = state.clear();
                let result = MuxClearResult { cleared_ids, state };
                write_json_line(writer, &result)?;
            }
            SshSchedulerRequest::MuxSessionCreate { session_id, limits } => {
                if !sessions.contains_key(&session_id) && sessions.len() >= MAX_SCHEDULER_SESSIONS {
                    return Err(format!(
                        "Active mux scheduler sessions reached hard limit {MAX_SCHEDULER_SESSIONS}"
                    )
                    .into());
                }
                sessions.insert(
                    session_id,
                    MuxSession {
                        state: MuxSchedulerState::new(),
                        limits: limits.unwrap_or_default().clamped(),
                    },
                );
                write_json_line(writer, &serde_json::json!({ "ok": true }))?;
            }
            SshSchedulerRequest::MuxSessionEnqueue {
                session_id,
                id,
                lane,
                bytes,
            } => {
                let session = sessions
                    .get_mut(&session_id)
                    .ok_or_else(|| format!("Unknown mux scheduler session: {session_id}"))?;
                let admission =
                    session
                        .state
                        .enqueue(MuxQueueItem { id, bytes }, lane, session.limits);
                write_json_line(writer, &admission)?;
            }
            SshSchedulerRequest::MuxSessionSelect { session_id } => {
                let session = sessions
                    .get_mut(&session_id)
                    .ok_or_else(|| format!("Unknown mux scheduler session: {session_id}"))?;
                let selected = session.state.select(session.limits);
                write_json_line(
                    writer,
                    &serde_json::json!({
                        "selectedId": selected.map(|(id, _)| id),
                        "lane": selected.map(|(_, lane)| lane),
                    }),
                )?;
            }
            SshSchedulerRequest::MuxSessionClear { session_id } => {
                let session = sessions
                    .get_mut(&session_id)
                    .ok_or_else(|| format!("Unknown mux scheduler session: {session_id}"))?;
                let cleared_ids = session.state.clear();
                write_json_line(writer, &serde_json::json!({ "clearedIds": cleared_ids }))?;
            }
            SshSchedulerRequest::MuxSessionClose { session_id } => {
                let existed = sessions.remove(&session_id).is_some();
                write_json_line(writer, &serde_json::json!({ "closed": existed }))?;
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn persistent_ndjson_mux_session_round_trip() {
        let requests = [
            r#"{"op":"mux_session_create","sessionId":"s1"}"#,
            r#"{"op":"mux_session_enqueue","sessionId":"s1","id":1,"lane":"ordinary","bytes":16}"#,
            r#"{"op":"mux_session_enqueue","sessionId":"s1","id":2,"lane":"liveness","bytes":8}"#,
            r#"{"op":"mux_session_select","sessionId":"s1"}"#,
            r#"{"op":"mux_session_clear","sessionId":"s1"}"#,
            r#"{"op":"mux_session_close","sessionId":"s1"}"#,
        ]
        .join("\n")
            + "\n";
        let mut output = Vec::new();
        serve_remote_ssh_scheduler(Cursor::new(requests.as_bytes()), &mut output).unwrap();
        let lines: Vec<serde_json::Value> = String::from_utf8(output)
            .unwrap()
            .lines()
            .map(|l| serde_json::from_str(l).unwrap())
            .collect();
        assert_eq!(lines.len(), 6);
        assert_eq!(lines[0]["ok"], true);
        assert_eq!(lines[1]["admitted"], true);
        assert_eq!(lines[2]["admitted"], true);
        assert_eq!(lines[3]["selectedId"], 2);
        assert_eq!(lines[3]["lane"], "liveness");
        assert_eq!(lines[4]["clearedIds"], serde_json::json!([1]));
        assert_eq!(lines[5]["closed"], true);
    }
}
