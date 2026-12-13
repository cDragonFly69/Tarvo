use crate::producer_pause::{
    BackpressureDecision, ClientBacklogSnapshot, DEFAULT_GLOBAL_HIGH_WATER_BYTES,
    DEFAULT_GLOBAL_LOW_WATER_BYTES, DEFAULT_SESSION_HIGH_WATER_BYTES,
    DEFAULT_SESSION_LOW_WATER_BYTES, PRODUCER_PAUSE_FAILSAFE_MS, PauseSource,
    ProducerPauseTransition, STREAM_BACKPRESSURE_STALL_WATCHDOG_MS, SessionProducerPauseState,
    StreamBackpressureController,
};
use crate::pty_scrollback::{
    DEFAULT_SCROLLBACK_MAX_BYTES, PtyScrollbackBuffer, ScrollbackSlice, ScrollbackStats,
    trim_trailing_utf8_bytes,
};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::io::{self, BufRead, Read, Write};

const MAX_PTY_REQUEST_BYTES: usize = 8 * 1024 * 1024;
const MAX_MANAGED_SESSIONS: usize = 256;

fn default_true() -> bool {
    true
}

#[derive(Debug, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum PtyScrollbackRequest {
    #[serde(rename_all = "camelCase")]
    CreateSession {
        session_id: String,
        max_bytes: Option<usize>,
        high_water_bytes: Option<usize>,
        low_water_bytes: Option<usize>,
        failsafe_ms: Option<u64>,
        stall_watchdog_ms: Option<u64>,
    },
    #[serde(rename_all = "camelCase")]
    DestroySession { session_id: String },
    #[serde(rename_all = "camelCase")]
    Append {
        session_id: String,
        data: String,
        #[serde(default)]
        now_ms: u64,
        #[serde(default = "default_true")]
        can_pause_stream: bool,
        #[serde(default)]
        has_stall_handler: bool,
    },
    #[serde(rename_all = "camelCase")]
    ReadTail {
        session_id: String,
        max_bytes: Option<usize>,
    },
    #[serde(rename_all = "camelCase")]
    ReadSlice {
        session_id: String,
        offset: u64,
        max_bytes: usize,
    },
    #[serde(rename_all = "camelCase")]
    AckConsumed { session_id: String, bytes: usize },
    #[serde(rename_all = "camelCase")]
    ClearScrollback { session_id: String },
    #[serde(rename_all = "camelCase")]
    ResizeLimit {
        session_id: String,
        max_bytes: usize,
    },
    #[serde(rename_all = "camelCase")]
    Pause {
        session_id: String,
        source: Option<PauseSource>,
        #[serde(default = "default_true")]
        can_pause_stream: bool,
        #[serde(default)]
        has_stall_handler: bool,
        now_ms: u64,
    },
    #[serde(rename_all = "camelCase")]
    Resume {
        session_id: String,
        source: Option<PauseSource>,
    },
    #[serde(rename_all = "camelCase")]
    Tick { session_id: String, now_ms: u64 },
    #[serde(rename_all = "camelCase")]
    Release { session_id: String, resume: bool },
    #[serde(rename_all = "camelCase")]
    Stats { session_id: String },
    #[serde(rename_all = "camelCase")]
    TrimUtf8Tail { data: String, max_bytes: usize },
    #[serde(rename_all = "camelCase")]
    EvaluateBackpressure {
        #[serde(default)]
        clients: Vec<ClientBacklogSnapshot>,
        #[serde(default)]
        droppable_sessions: Vec<String>,
        #[serde(default)]
        session_owners: BTreeMap<String, String>,
        global_high_water_bytes: Option<usize>,
        global_low_water_bytes: Option<usize>,
        session_high_water_bytes: Option<usize>,
        session_low_water_bytes: Option<usize>,
        release_stalled_session: Option<String>,
        clear_client_id: Option<String>,
        #[serde(default)]
        clear_all: bool,
    },
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PtyScrollbackResponse {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stats: Option<ScrollbackStats>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub slice: Option<ScrollbackSlice>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub flow: Option<ProducerPauseTransition>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub decision: Option<BackpressureDecision>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub byte_len: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub truncated: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub destroyed: Option<bool>,
}

impl PtyScrollbackResponse {
    fn ok_empty() -> Self {
        Self {
            ok: true,
            error: None,
            stats: None,
            slice: None,
            flow: None,
            decision: None,
            data: None,
            byte_len: None,
            truncated: None,
            destroyed: None,
        }
    }

    fn err(msg: impl Into<String>) -> Self {
        Self {
            ok: false,
            error: Some(msg.into()),
            stats: None,
            slice: None,
            flow: None,
            decision: None,
            data: None,
            byte_len: None,
            truncated: None,
            destroyed: None,
        }
    }
}

struct ManagedPtySession {
    scrollback: PtyScrollbackBuffer,
    flow: SessionProducerPauseState,
}

#[derive(Default)]
pub struct PtyScrollbackService {
    sessions: HashMap<String, ManagedPtySession>,
    backpressure: StreamBackpressureController,
}

impl PtyScrollbackService {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn handle_request(&mut self, request: PtyScrollbackRequest) -> PtyScrollbackResponse {
        match request {
            PtyScrollbackRequest::CreateSession {
                session_id,
                max_bytes,
                high_water_bytes,
                low_water_bytes,
                failsafe_ms,
                stall_watchdog_ms,
            } => {
                if session_id.trim().is_empty() {
                    return PtyScrollbackResponse::err("sessionId must not be empty");
                }
                if self.sessions.len() >= MAX_MANAGED_SESSIONS
                    && !self.sessions.contains_key(&session_id)
                {
                    return PtyScrollbackResponse::err(format!(
                        "maximum managed PTY sessions ({MAX_MANAGED_SESSIONS}) exceeded"
                    ));
                }
                let scrollback =
                    PtyScrollbackBuffer::new(max_bytes.unwrap_or(DEFAULT_SCROLLBACK_MAX_BYTES));
                let flow = SessionProducerPauseState::new(
                    high_water_bytes.unwrap_or(DEFAULT_SESSION_HIGH_WATER_BYTES),
                    low_water_bytes.unwrap_or(DEFAULT_SESSION_LOW_WATER_BYTES),
                    failsafe_ms.unwrap_or(PRODUCER_PAUSE_FAILSAFE_MS),
                    stall_watchdog_ms.unwrap_or(STREAM_BACKPRESSURE_STALL_WATCHDOG_MS),
                );
                let stats = scrollback.stats();
                let flow_snap = flow.snapshot();
                self.sessions
                    .insert(session_id, ManagedPtySession { scrollback, flow });
                let mut resp = PtyScrollbackResponse::ok_empty();
                resp.stats = Some(stats);
                resp.flow = Some(flow_snap);
                resp
            }
            PtyScrollbackRequest::DestroySession { session_id } => {
                let removed = self.sessions.remove(&session_id).is_some();
                let mut resp = PtyScrollbackResponse::ok_empty();
                resp.destroyed = Some(removed);
                resp
            }
            PtyScrollbackRequest::Append {
                session_id,
                data,
                now_ms,
                can_pause_stream,
                has_stall_handler,
            } => {
                let Some(session) = self.sessions.get_mut(&session_id) else {
                    return PtyScrollbackResponse::err(format!("unknown sessionId: {session_id}"));
                };
                let bytes = data.as_bytes();
                let stats = session.scrollback.append(bytes);
                let flow = session.flow.record_produced(
                    bytes.len(),
                    can_pause_stream,
                    has_stall_handler,
                    now_ms,
                );
                let mut resp = PtyScrollbackResponse::ok_empty();
                resp.stats = Some(stats);
                resp.flow = Some(flow);
                resp
            }
            PtyScrollbackRequest::ReadTail {
                session_id,
                max_bytes,
            } => {
                let Some(session) = self.sessions.get(&session_id) else {
                    return PtyScrollbackResponse::err(format!("unknown sessionId: {session_id}"));
                };
                let mut resp = PtyScrollbackResponse::ok_empty();
                resp.slice = Some(session.scrollback.read_tail(max_bytes));
                resp
            }
            PtyScrollbackRequest::ReadSlice {
                session_id,
                offset,
                max_bytes,
            } => {
                let Some(session) = self.sessions.get(&session_id) else {
                    return PtyScrollbackResponse::err(format!("unknown sessionId: {session_id}"));
                };
                let mut resp = PtyScrollbackResponse::ok_empty();
                resp.slice = Some(session.scrollback.read_slice(offset, max_bytes));
                resp
            }
            PtyScrollbackRequest::AckConsumed { session_id, bytes } => {
                let Some(session) = self.sessions.get_mut(&session_id) else {
                    return PtyScrollbackResponse::err(format!("unknown sessionId: {session_id}"));
                };
                let mut resp = PtyScrollbackResponse::ok_empty();
                resp.flow = Some(session.flow.record_consumed(bytes));
                resp
            }
            PtyScrollbackRequest::ClearScrollback { session_id } => {
                let Some(session) = self.sessions.get_mut(&session_id) else {
                    return PtyScrollbackResponse::err(format!("unknown sessionId: {session_id}"));
                };
                let mut resp = PtyScrollbackResponse::ok_empty();
                resp.stats = Some(session.scrollback.clear());
                resp
            }
            PtyScrollbackRequest::ResizeLimit {
                session_id,
                max_bytes,
            } => {
                let Some(session) = self.sessions.get_mut(&session_id) else {
                    return PtyScrollbackResponse::err(format!("unknown sessionId: {session_id}"));
                };
                let mut resp = PtyScrollbackResponse::ok_empty();
                resp.stats = Some(session.scrollback.resize_limit(max_bytes));
                resp
            }
            PtyScrollbackRequest::Pause {
                session_id,
                source,
                can_pause_stream,
                has_stall_handler,
                now_ms,
            } => {
                let Some(session) = self.sessions.get_mut(&session_id) else {
                    return PtyScrollbackResponse::err(format!("unknown sessionId: {session_id}"));
                };
                let flow = match source.unwrap_or(PauseSource::Client) {
                    PauseSource::Client => session.flow.pause_client(now_ms),
                    PauseSource::Stream => session.flow.set_stream_backpressured(
                        true,
                        can_pause_stream,
                        has_stall_handler,
                        now_ms,
                    ),
                };
                let mut resp = PtyScrollbackResponse::ok_empty();
                resp.flow = Some(flow);
                resp
            }
            PtyScrollbackRequest::Resume { session_id, source } => {
                let Some(session) = self.sessions.get_mut(&session_id) else {
                    return PtyScrollbackResponse::err(format!("unknown sessionId: {session_id}"));
                };
                let mut resp = PtyScrollbackResponse::ok_empty();
                resp.flow = Some(session.flow.resume(source.unwrap_or(PauseSource::Client)));
                resp
            }
            PtyScrollbackRequest::Tick { session_id, now_ms } => {
                let Some(session) = self.sessions.get_mut(&session_id) else {
                    return PtyScrollbackResponse::err(format!("unknown sessionId: {session_id}"));
                };
                let mut resp = PtyScrollbackResponse::ok_empty();
                resp.flow = Some(session.flow.tick(now_ms));
                resp
            }
            PtyScrollbackRequest::Release { session_id, resume } => {
                let Some(session) = self.sessions.get_mut(&session_id) else {
                    return PtyScrollbackResponse::err(format!("unknown sessionId: {session_id}"));
                };
                let mut resp = PtyScrollbackResponse::ok_empty();
                resp.flow = Some(session.flow.release(resume));
                resp
            }
            PtyScrollbackRequest::Stats { session_id } => {
                let Some(session) = self.sessions.get(&session_id) else {
                    return PtyScrollbackResponse::err(format!("unknown sessionId: {session_id}"));
                };
                let mut resp = PtyScrollbackResponse::ok_empty();
                resp.stats = Some(session.scrollback.stats());
                resp.flow = Some(session.flow.snapshot());
                resp
            }
            PtyScrollbackRequest::TrimUtf8Tail { data, max_bytes } => {
                let raw = data.as_bytes();
                let trimmed = trim_trailing_utf8_bytes(raw, max_bytes);
                let mut resp = PtyScrollbackResponse::ok_empty();
                resp.data = Some(String::from_utf8_lossy(trimmed).into_owned());
                resp.byte_len = Some(trimmed.len());
                resp.truncated = Some(trimmed.len() < raw.len());
                resp
            }
            PtyScrollbackRequest::EvaluateBackpressure {
                clients,
                droppable_sessions,
                session_owners,
                global_high_water_bytes,
                global_low_water_bytes,
                session_high_water_bytes,
                session_low_water_bytes,
                release_stalled_session,
                clear_client_id,
                clear_all,
            } => {
                if global_high_water_bytes.is_some()
                    || global_low_water_bytes.is_some()
                    || session_high_water_bytes.is_some()
                    || session_low_water_bytes.is_some()
                {
                    self.backpressure = StreamBackpressureController::new(
                        global_high_water_bytes.unwrap_or(DEFAULT_GLOBAL_HIGH_WATER_BYTES),
                        global_low_water_bytes.unwrap_or(DEFAULT_GLOBAL_LOW_WATER_BYTES),
                        session_high_water_bytes.unwrap_or(DEFAULT_SESSION_HIGH_WATER_BYTES),
                        session_low_water_bytes.unwrap_or(DEFAULT_SESSION_LOW_WATER_BYTES),
                    );
                }
                if clear_all {
                    self.backpressure.clear(None);
                } else if let Some(cid) = clear_client_id.as_deref() {
                    self.backpressure.clear(Some(cid));
                } else {
                    self.backpressure.replace_clients(clients);
                }
                if let Some(sid) = release_stalled_session.as_deref() {
                    self.backpressure.release_stalled_session(sid);
                }
                let droppable: BTreeSet<String> = droppable_sessions.into_iter().collect();
                let decision = self.backpressure.evaluate(&droppable, &session_owners);
                let mut resp = PtyScrollbackResponse::ok_empty();
                resp.decision = Some(decision);
                resp
            }
        }
    }
}

/// Serves bounded NDJSON requests for PTY scrollback and producer-pause flow control.
pub fn serve_runtime_pty_scrollback(
    mut reader: impl BufRead,
    mut writer: impl Write,
) -> io::Result<()> {
    let mut service = PtyScrollbackService::new();
    let mut buf = Vec::new();

    loop {
        buf.clear();
        let mut limited = (&mut reader).take((MAX_PTY_REQUEST_BYTES + 1) as u64);
        let read_len = limited.read_until(b'\n', &mut buf)?;
        if read_len == 0 {
            break;
        }
        if read_len > MAX_PTY_REQUEST_BYTES {
            // Drain remainder of oversized line so framing recovers cleanly.
            if buf.last() != Some(&b'\n') {
                let mut discard = Vec::new();
                loop {
                    discard.clear();
                    let n = reader.read_until(b'\n', &mut discard)?;
                    if n == 0 || discard.last() == Some(&b'\n') {
                        break;
                    }
                }
            }
            let resp = PtyScrollbackResponse::err("runtime-pty-scrollback request exceeds 8 MiB");
            serde_json::to_writer(&mut writer, &resp)?;
            writeln!(writer)?;
            writer.flush()?;
            continue;
        }

        let trimmed = buf
            .iter()
            .copied()
            .skip_while(|b| b.is_ascii_whitespace())
            .collect::<Vec<u8>>();
        if trimmed.is_empty() {
            continue;
        }

        let resp = match serde_json::from_slice::<PtyScrollbackRequest>(&trimmed) {
            Ok(req) => service.handle_request(req),
            Err(err) => PtyScrollbackResponse::err(format!("invalid request JSON: {err}")),
        };
        serde_json::to_writer(&mut writer, &resp)?;
        writeln!(writer)?;
        writer.flush()?;
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::producer_pause::ProducerAction;
    use std::io::Cursor;

    #[test]
    fn ndjson_protocol_roundtrip_scrollback_and_flow_control() {
        let input = [
            r#"{"op":"create_session","sessionId":"s1","maxBytes":16,"highWaterBytes":10,"lowWaterBytes":4,"failsafeMs":5000,"stallWatchdogMs":60000}"#,
            r#"{"op":"append","sessionId":"s1","data":"hello世界!","nowMs":100,"canPauseStream":true,"hasStallHandler":true}"#,
            r#"{"op":"read_slice","sessionId":"s1","offset":0,"maxBytes":7}"#,
            r#"{"op":"ack_consumed","sessionId":"s1","bytes":9}"#,
            r#"{"op":"trim_utf8_tail","data":"abc中文def","maxBytes":7}"#,
            r#"{"op":"destroy_session","sessionId":"s1"}"#,
        ]
        .join("\n")
            + "\n";

        let mut output = Vec::new();
        serve_runtime_pty_scrollback(Cursor::new(input.as_bytes()), &mut output).unwrap();
        let lines: Vec<PtyScrollbackResponse> = String::from_utf8(output)
            .unwrap()
            .lines()
            .map(|l| serde_json::from_str(l).unwrap())
            .collect();

        assert_eq!(lines.len(), 6);
        assert!(lines.iter().all(|r| r.ok));

        // Append of "hello世界!" (12 bytes >= 10 high water) pauses producer
        let append_flow = lines[1].flow.as_ref().unwrap();
        assert_eq!(append_flow.action, ProducerAction::Pause);
        assert!(append_flow.effective_paused);

        // Read slice with maxBytes=7 on "hello世界!" avoids splitting '世' -> "hello" (5 bytes)
        let slice = lines[2].slice.as_ref().unwrap();
        assert_eq!(slice.data, "hello");
        assert!(slice.has_more);

        // Ack 9 bytes -> pending becomes 3 <= 4 low water -> resumes producer
        let ack_flow = lines[3].flow.as_ref().unwrap();
        assert_eq!(ack_flow.action, ProducerAction::Resume);
        assert!(!ack_flow.effective_paused);

        // Trim UTF-8 tail
        assert_eq!(lines[4].data.as_deref(), Some("文def"));
        assert_eq!(lines[4].truncated, Some(true));

        // Destroy
        assert_eq!(lines[5].destroyed, Some(true));
    }

    #[test]
    fn ndjson_protocol_returns_error_on_unknown_session_or_bad_json() {
        let input = "{\"op\":\"read_tail\",\"sessionId\":\"missing\"}\nnot-json\n";
        let mut output = Vec::new();
        serve_runtime_pty_scrollback(Cursor::new(input.as_bytes()), &mut output).unwrap();
        let lines: Vec<PtyScrollbackResponse> = String::from_utf8(output)
            .unwrap()
            .lines()
            .map(|l| serde_json::from_str(l).unwrap())
            .collect();

        assert_eq!(lines.len(), 2);
        assert!(!lines[0].ok);
        assert!(lines[0].error.as_deref().unwrap().contains("unknown sessionId"));
        assert!(!lines[1].ok);
        assert!(lines[1].error.as_deref().unwrap().contains("invalid request JSON"));
    }
}
